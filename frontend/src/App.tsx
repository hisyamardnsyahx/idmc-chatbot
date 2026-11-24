import { cn } from './lib/utils'
import { ChatOverlay } from './components/chatbot'
import type { ChatUser } from './components/chatbot'

// Static sample data for the local host page only.
const user: ChatUser = { name: 'User', role: 'Pengguna' }

const suggestions = ['Dashboard Koperasi', 'Data penduduk DIY', 'Statistik pendidikan']

// Empty host page standing in for the dashboard the widget will float over.
// `?panel=1` renders the panel edge-to-edge for the iframe embed on the
// proxied portal: transparent host (no backdrop div behind the widget) and
// the panel pre-opened, so visitors never see a nested launcher.
function App() {
  const panel = new URLSearchParams(window.location.search).get('panel') === '1'
  return (
    <div
      className={cn(
        'idmc-host',
        panel
          ? '[block-size:100dvh] [background:transparent]'
          : '[min-block-size:100vh] [background:var(--idmc-color-neutral-300)]',
      )}
    >
      <ChatOverlay
        user={user}
        suggestions={suggestions}
        initialOpen={panel}
        embed={panel}
      />
    </div>
  )
}

export default App
