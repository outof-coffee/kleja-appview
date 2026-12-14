import { createServer } from 'node:http'
import { env } from './config.js'
import { createData } from './data.js'
import { createHandler } from './routes.js'

const port = Number(env('PORT'))

createServer(createHandler(createData())).listen(port, '127.0.0.1', () => console.log(`listening on ${port}`))
