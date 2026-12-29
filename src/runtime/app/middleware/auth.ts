import { defineNuxtRouteMiddleware } from '#app'
import { requireSession } from '../guards'

export default defineNuxtRouteMiddleware(to => requireSession(to))
