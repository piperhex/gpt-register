import { configureStore } from '@reduxjs/toolkit'
import { useDispatch, useSelector } from 'react-redux'
import type { TypedUseSelectorHook } from 'react-redux'
import appReducer from './appSlice'
import { resourceReducers } from './resourcesSlice'
import settingsReducer from './settingsSlice'

export const store = configureStore({
  reducer: {
    app: appReducer,
    ...resourceReducers,
    settings: settingsReducer,
  },
})

export type RootState = ReturnType<typeof store.getState>
export type AppDispatch = typeof store.dispatch

export const useAppDispatch = useDispatch.withTypes<AppDispatch>()
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector
