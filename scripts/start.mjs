import { existsSync } from 'node:fs'

if (!process.env.RENDER && existsSync('.env.local')) process.loadEnvFile('.env.local')
if (existsSync('.env')) process.loadEnvFile('.env')
process.env.NODE_ENV='production'
await import('../server/index.mjs')
