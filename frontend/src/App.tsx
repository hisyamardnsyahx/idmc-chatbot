import { cn } from './lib/utils'
import { ChatOverlay } from './components/chatbot'
import type { ChatUser } from './components/chatbot'
import { ChatPage } from './web/ChatPage'
import { previewConversationStore } from './web/conversationStorage'

// Static sample data for the local host page only.
const user: ChatUser = { name: 'User', role: 'Pengguna' }

const suggestions = [
  'Berapa jumlah sentra industri kecil dan menengah (IKM) di DIY?',
  'Volume kendaraan CCTV perbatasan kota',
  'Data kepegawaian ASN berdasarkan pendidikan',
  'Peta rencana arsitektur SPBE DIY',
]

// Empty host page standing in for the dashboard the widget will float over.
// `?panel=1` renders the panel edge-to-edge for the iframe embed on the
// proxied portal: transparent host (no backdrop div behind the widget) and
// the panel pre-opened, so visitors never see a nested launcher.
// `?view=overlay` renders the standalone preview overlay with its
// conversation store (origin/main web feature).
function App() {
  const params = new URLSearchParams(window.location.search)
  const panel = params.get('panel') === '1'
  if (panel) {
    return (
      <div
        className={cn(
          'idmc-host',
          '[block-size:100dvh] [background:transparent]',
        )}
      >
        <ChatOverlay
          user={user}
          suggestions={suggestions}
          initialOpen
          embed
          expandedUrl={new URL('.', window.location.href).href}
        />
      </div>
    )
  }
  if (params.get('view') === 'overlay') {
    return (
      <ChatOverlay
        user={user}
        suggestions={suggestions}
        conversationStore={previewConversationStore}
        expandedUrl={new URL('.', window.location.href).href}
      />
    )
  }
  return <ChatPage />
}

export default App
