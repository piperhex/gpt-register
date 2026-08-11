use std::{
    io::Write,
    net::{SocketAddr, TcpListener, TcpStream},
    path::PathBuf,
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};

#[cfg(debug_assertions)]
use std::{
    io::{BufRead, BufReader},
    path::Path,
    process::{Child, Command as StdCommand, Stdio},
};

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, State};
#[cfg(not(debug_assertions))]
use tauri_plugin_shell::{
    process::{CommandChild, CommandEvent},
    ShellExt,
};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct BackendInfo {
    ready: bool,
    data_dir: String,
    settings_file: String,
}

#[derive(Debug, Clone)]
struct BackendConnection {
    base_url: String,
    auth_token: String,
    data_dir: PathBuf,
    settings_file: PathBuf,
}

enum BackendProcess {
    #[cfg(debug_assertions)]
    Dev(Child),
    #[cfg(not(debug_assertions))]
    Bundled(CommandChild),
}

impl BackendProcess {
    fn kill(self) {
        match self {
            #[cfg(debug_assertions)]
            Self::Dev(mut child) => {
                let _ = child.kill();
                let _ = child.wait();
            }
            #[cfg(not(debug_assertions))]
            Self::Bundled(child) => {
                let _ = child.kill();
            }
        }
    }
}

struct BackendState {
    process: Mutex<Option<BackendProcess>>,
    connection: Mutex<Option<BackendConnection>>,
    client: reqwest::Client,
}

impl Default for BackendState {
    fn default() -> Self {
        Self {
            process: Mutex::new(None),
            connection: Mutex::new(None),
            client: reqwest::Client::builder()
                .connect_timeout(Duration::from_secs(10))
                .timeout(Duration::from_secs(240))
                .build()
                .expect("failed to create local backend client"),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct BackendLog {
    stream: String,
    message: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackendRequest {
    method: String,
    path: String,
    body: Option<Value>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct BackendResponse {
    status: u16,
    body: Value,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct BackendDownload {
    filename: String,
    content_type: String,
    body_base64: String,
}

fn reserve_loopback_port() -> Result<u16, String> {
    TcpListener::bind(("127.0.0.1", 0))
        .map_err(|error| format!("无法分配本地端口：{error}"))?
        .local_addr()
        .map(|address| address.port())
        .map_err(|error| format!("无法读取本地端口：{error}"))
}

fn emit_log(app: &AppHandle, stream: &str, bytes: &[u8]) {
    let message = String::from_utf8_lossy(bytes).trim().to_owned();
    if message.is_empty() {
        return;
    }
    let _ = app.emit(
        "backend-log",
        BackendLog {
            stream: stream.to_owned(),
            message,
        },
    );
}

#[cfg(debug_assertions)]
fn pipe_dev_output<R>(reader: R, app: AppHandle, stream: &'static str)
where
    R: std::io::Read + Send + 'static,
{
    thread::spawn(move || {
        for line in BufReader::new(reader).split(b'\n').flatten() {
            emit_log(&app, stream, &line);
        }
    });
}

#[cfg(debug_assertions)]
fn dev_project_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("src-tauri must have a project parent")
        .to_path_buf()
}

#[cfg(debug_assertions)]
fn dev_python(project_root: &Path) -> PathBuf {
    if let Some(explicit) = std::env::var_os("GPT_FREE_REGISTER_PYTHON") {
        return explicit.into();
    }
    #[cfg(windows)]
    let candidate = project_root
        .join(".venv")
        .join("Scripts")
        .join("python.exe");
    #[cfg(not(windows))]
    let candidate = project_root.join(".venv").join("bin").join("python3");
    if candidate.exists() {
        return candidate;
    }
    #[cfg(windows)]
    return PathBuf::from("python");
    #[cfg(not(windows))]
    return PathBuf::from("python3");
}

#[cfg(debug_assertions)]
fn spawn_dev_backend(
    app: &AppHandle,
    args: &[String],
    project_root: &Path,
) -> Result<BackendProcess, String> {
    let backend_dir = project_root.join("backend");
    let script = backend_dir.join("web.py");
    if !script.exists() {
        return Err(format!("未找到开发后端：{}", script.display()));
    }
    let mut command = StdCommand::new(dev_python(project_root));
    command
        .arg(script)
        .args(args)
        .current_dir(&backend_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    let mut child = command
        .spawn()
        .map_err(|error| format!("无法启动 Python 后端：{error}"))?;
    if let Some(stdout) = child.stdout.take() {
        pipe_dev_output(stdout, app.clone(), "stdout");
    }
    if let Some(stderr) = child.stderr.take() {
        pipe_dev_output(stderr, app.clone(), "stderr");
    }
    Ok(BackendProcess::Dev(child))
}

#[cfg(not(debug_assertions))]
fn spawn_bundled_backend(app: &AppHandle, args: &[String]) -> Result<BackendProcess, String> {
    let command = app
        .shell()
        .sidecar("gpt-free-register-backend")
        .map_err(|error| format!("无法定位后端 sidecar：{error}"))?
        .args(args);
    let (mut events, child) = command
        .spawn()
        .map_err(|error| format!("无法启动后端 sidecar：{error}"))?;
    let event_app = app.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(event) = events.recv().await {
            match event {
                CommandEvent::Stdout(bytes) => emit_log(&event_app, "stdout", &bytes),
                CommandEvent::Stderr(bytes) => emit_log(&event_app, "stderr", &bytes),
                CommandEvent::Error(message) => emit_log(&event_app, "error", message.as_bytes()),
                CommandEvent::Terminated(payload) => {
                    let message = format!(
                        "后端进程已退出（code={:?}, signal={:?}）",
                        payload.code, payload.signal
                    );
                    emit_log(&event_app, "system", message.as_bytes());
                }
                _ => {}
            }
        }
    });
    Ok(BackendProcess::Bundled(child))
}

fn wait_until_listening(port: u16, timeout: Duration) -> Result<(), String> {
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let started = Instant::now();
    while started.elapsed() < timeout {
        if TcpStream::connect_timeout(&address, Duration::from_millis(250)).is_ok() {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(120));
    }
    Err(format!("后端在 {} 秒内未就绪", timeout.as_secs()))
}

fn to_backend_info(connection: &BackendConnection) -> BackendInfo {
    BackendInfo {
        ready: true,
        data_dir: connection.data_dir.to_string_lossy().into_owned(),
        settings_file: connection.settings_file.to_string_lossy().into_owned(),
    }
}

fn request_backend_shutdown(connection: &BackendConnection) {
    let Some(address) = connection
        .base_url
        .strip_prefix("http://")
        .and_then(|value| value.parse::<SocketAddr>().ok())
    else {
        return;
    };
    let timeout = Duration::from_millis(250);
    let Ok(mut stream) = TcpStream::connect_timeout(&address, timeout) else {
        return;
    };
    let _ = stream.set_write_timeout(Some(timeout));
    let request = format!(
        "POST /api/desktop/shutdown HTTP/1.1\r\nHost: {address}\r\nX-Auth-Code: {}\r\nAccept: application/json\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
        connection.auth_token
    );
    if stream.write_all(request.as_bytes()).is_ok() {
        let _ = stream.flush();
        thread::sleep(Duration::from_millis(250));
    }
}

fn stop_backend_inner(state: &BackendState) {
    let connection = state
        .connection
        .lock()
        .expect("connection lock poisoned")
        .take();
    if let Some(connection) = connection {
        request_backend_shutdown(&connection);
    }
    if let Some(process) = state.process.lock().expect("process lock poisoned").take() {
        process.kill();
    }
}

#[tauri::command]
async fn start_backend(
    app: AppHandle,
    state: State<'_, BackendState>,
) -> Result<BackendInfo, String> {
    if let Some(connection) = state
        .connection
        .lock()
        .map_err(|_| "后端状态锁已损坏".to_owned())?
        .clone()
    {
        return Ok(to_backend_info(&connection));
    }

    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法解析应用数据目录：{error}"))?;
    let config_dir = app
        .path()
        .app_config_dir()
        .map_err(|error| format!("无法解析应用配置目录：{error}"))?;
    let settings_file = config_dir.join("settings.json");
    for directory in [
        data_dir.clone(),
        data_dir.join("注册日志"),
        data_dir.join("codex_accounts"),
        data_dir.join("codex_agent_accounts"),
        data_dir.join("accounts"),
        config_dir,
    ] {
        std::fs::create_dir_all(&directory)
            .map_err(|error| format!("无法创建目录 {}：{error}", directory.display()))?;
    }

    let port = reserve_loopback_port()?;
    let auth_token = Uuid::new_v4().simple().to_string();
    let args = vec![
        "--host".to_owned(),
        "127.0.0.1".to_owned(),
        "--port".to_owned(),
        port.to_string(),
        "--auth-code".to_owned(),
        auth_token.clone(),
        "--data-dir".to_owned(),
        data_dir.to_string_lossy().into_owned(),
        "--config-file".to_owned(),
        settings_file.to_string_lossy().into_owned(),
    ];

    #[cfg(debug_assertions)]
    let process = spawn_dev_backend(&app, &args, &dev_project_root())?;
    #[cfg(not(debug_assertions))]
    let process = spawn_bundled_backend(&app, &args)?;

    *state
        .process
        .lock()
        .map_err(|_| "后端进程锁已损坏".to_owned())? = Some(process);

    if let Err(error) = tauri::async_runtime::spawn_blocking(move || {
        wait_until_listening(port, Duration::from_secs(60))
    })
    .await
    .map_err(|join_error| format!("等待后端失败：{join_error}"))?
    {
        stop_backend_inner(&state);
        return Err(error);
    }

    let connection = BackendConnection {
        base_url: format!("http://127.0.0.1:{port}"),
        auth_token,
        data_dir,
        settings_file,
    };
    *state
        .connection
        .lock()
        .map_err(|_| "后端状态锁已损坏".to_owned())? = Some(connection.clone());
    Ok(to_backend_info(&connection))
}

#[tauri::command]
fn stop_backend(state: State<'_, BackendState>) -> bool {
    let was_running = state
        .connection
        .lock()
        .map(|connection| connection.is_some())
        .unwrap_or(false);
    stop_backend_inner(&state);
    was_running
}

fn validate_request(request: &BackendRequest) -> Result<String, String> {
    let method = request.method.trim().to_ascii_uppercase();
    if !matches!(method.as_str(), "GET" | "POST") {
        return Err("只允许 GET/POST 请求".to_owned());
    }
    let path = request.path.trim();
    if !path.starts_with("/api/") || path.contains("..") || path.contains("://") {
        return Err("非法后端 API 路径".to_owned());
    }
    if path.split('?').next() == Some("/api/desktop/shutdown") {
        return Err("该后端 API 路径仅供桌面宿主使用".to_owned());
    }
    Ok(method)
}

fn active_connection(state: &BackendState) -> Result<BackendConnection, String> {
    state
        .connection
        .lock()
        .map_err(|_| "后端状态锁已损坏".to_owned())?
        .clone()
        .ok_or_else(|| "后端尚未启动".to_owned())
}

async fn send_backend_request(
    state: &BackendState,
    request: &BackendRequest,
) -> Result<reqwest::Response, String> {
    let method = validate_request(request)?;
    let connection = active_connection(state)?;
    let url = format!("{}{}", connection.base_url, request.path);
    let mut builder = match method.as_str() {
        "GET" => state.client.get(url),
        "POST" => state.client.post(url),
        _ => unreachable!(),
    }
    .header("X-Auth-Code", connection.auth_token)
    .header("Accept", "application/json");
    if let Some(body) = request.body.as_ref() {
        builder = builder.json(body);
    }
    builder
        .send()
        .await
        .map_err(|error| format!("本地后端请求失败：{error}"))
}

#[tauri::command]
async fn backend_request(
    state: State<'_, BackendState>,
    request: BackendRequest,
) -> Result<BackendResponse, String> {
    let response = send_backend_request(&state, &request).await?;
    let status = response.status().as_u16();
    let text = response
        .text()
        .await
        .map_err(|error| format!("读取后端响应失败：{error}"))?;
    let body =
        serde_json::from_str(&text).unwrap_or_else(|_| json!({ "ok": false, "error": text }));
    Ok(BackendResponse { status, body })
}

fn response_filename(headers: &reqwest::header::HeaderMap) -> String {
    headers
        .get(reqwest::header::CONTENT_DISPOSITION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split("filename=").nth(1))
        .map(|value| value.trim().trim_matches('"').replace(['/', '\\'], "_"))
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "download.bin".to_owned())
}

#[tauri::command]
async fn backend_download(
    state: State<'_, BackendState>,
    request: BackendRequest,
) -> Result<BackendDownload, String> {
    let response = send_backend_request(&state, &request).await?;
    let status = response.status();
    let filename = response_filename(response.headers());
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_owned();
    let bytes = response
        .bytes()
        .await
        .map_err(|error| format!("读取下载内容失败：{error}"))?;
    if !status.is_success() {
        let message = String::from_utf8_lossy(&bytes);
        return Err(format!("下载失败（{}）：{}", status.as_u16(), message));
    }
    Ok(BackendDownload {
        filename,
        content_type,
        body_base64: BASE64.encode(bytes),
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(
            tauri_plugin_log::Builder::default()
                .level(log::LevelFilter::Info)
                .build(),
        )
        .manage(BackendState::default())
        .invoke_handler(tauri::generate_handler![
            start_backend,
            stop_backend,
            backend_request,
            backend_download
        ])
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                let state = window.state::<BackendState>();
                stop_backend_inner(&state);
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running GPT Free Register");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_non_api_and_traversal_paths() {
        for path in [
            "/",
            "/api/../secret",
            "https://example.com/api/jobs",
            "/api/desktop/shutdown",
            "/api/desktop/shutdown?source=renderer",
        ] {
            let request = BackendRequest {
                method: "GET".into(),
                path: path.into(),
                body: None,
            };
            assert!(validate_request(&request).is_err());
        }
    }

    #[test]
    fn accepts_known_http_methods_on_api_paths() {
        for method in ["GET", "post"] {
            let request = BackendRequest {
                method: method.into(),
                path: "/api/jobs?page=1".into(),
                body: None,
            };
            assert_eq!(
                validate_request(&request).unwrap(),
                method.to_ascii_uppercase()
            );
        }
    }
}
