import { startGame } from './app'
import './style.css'

startGame().catch((err) => {
  console.error(err)
  document.body.insertAdjacentHTML('beforeend', `<pre style="color:#f66;padding:16px">부팅 실패: ${String(err)}</pre>`)
})
