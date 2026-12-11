import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'

// 개발 서버 전용: 경기 화면의 '이 장면 이상함' 버튼이 보낸 장면을 저장소의 flags/ 폴더에 파일로 남긴다 (tools/flag_view.mjs로 읽는다)
const flagSaver = () => ({
  name: 'flag-saver',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__flag', (req, res) => {
      if (req.method !== 'POST') { res.statusCode = 405; return res.end() }
      let body = ''
      req.on('data', (c) => { body += c })
      req.on('end', () => {
        try {
          const j = JSON.parse(body)
          const dir = path.resolve(server.config.root, '..', 'flags') // 서버를 어디서 켜든 저장소의 flags/ (전에는 켠 위치 기준이라 C:\flags로 새기도 했다)
          fs.mkdirSync(dir, { recursive: true })
          const file = path.join(dir, String(j.id).replace(/[^0-9]/g, '') + '.json')
          const cur = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}
          fs.writeFileSync(file, JSON.stringify({ ...cur, ...j }))
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify({ ok: true, n: fs.readdirSync(dir).filter((x) => x.endsWith('.json')).length }))
        } catch (e) { res.statusCode = 400; res.end(String(e)) }
      })
    })
  },
})

// base: GitHub Pages는 '/<레포 이름>/' 하위 경로에서 서비스되므로 빌드 때 VITE_BASE로 지정한다(기본 '/').
// 개발 중에는 /api 요청을 Flask(5000)로 넘긴다(Docker/ECS 버전의 상태 정보용, 없어도 앱은 동작).
export default defineConfig({
  base: process.env.VITE_BASE || '/',
  plugins: [react(), flagSaver()],
  server: { proxy: { '/api': 'http://localhost:5000' } },
})
