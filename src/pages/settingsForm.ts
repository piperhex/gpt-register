import { useEffect } from 'react'
import type { FormInstance } from 'antd'
import type { ConfigField, ConfigValue } from '../api/types'

export function toSettingsFormValue(field: ConfigField): ConfigValue {
  if (field.type === 'list_str_multiline' && Array.isArray(field.value)) return field.value.join('\n')
  return field.value
}

export function settingsFormValues(fields: ConfigField[]): Record<string, ConfigValue> {
  return Object.fromEntries(fields.map((field) => [field.key, toSettingsFormValue(field)]))
}

export function useHydrateSettingsForm(
  form: Pick<FormInstance<Record<string, ConfigValue>>, 'setFieldsValue'>,
  fields: ConfigField[],
) {
  useEffect(() => {
    if (!fields.length) return
    form.setFieldsValue(settingsFormValues(fields))
  }, [fields, form])
}
