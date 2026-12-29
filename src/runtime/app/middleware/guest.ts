import { defineNuxtRouteMiddleware } from '#app'
import { requireGuest } from '../guards'

export default defineNuxtRouteMiddleware(() => requireGuest())
