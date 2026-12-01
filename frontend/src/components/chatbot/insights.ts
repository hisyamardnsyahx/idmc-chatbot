/**
 * Curated dynamic insights and fun facts based on authentic IDMC Pemda DIY datasets.
 * Used for the 2-minute proactive engagement nudge.
 * Strictly 0 emotes to ensure professional, non-slop government digital service.
 */

export interface DynamicInsight {
  id: string
  title: string
  fact: string
  suggestedPrompt: string
}

export const DYNAMIC_INSIGHTS_POOL: DynamicInsight[] = [
  {
    id: 'pembangunan-belanja',
    title: 'Realisasi Belanja & Pembangunan DIY',
    fact: 'Pemerintah Daerah DIY mencatat realisasi anggaran belanja dan program pembangunan fisik serta non-fisik secara transparan pada Dashboard Pembangunan IDMC.',
    suggestedPrompt: 'Berapa realisasi belanja dan target belanja di Pemda DIY?',
  },
  {
    id: 'simpeg-asn',
    title: 'Statistik Kepegawaian ASN Pemda DIY',
    fact: 'Data kepegawaian ASN di lingkungan Pemda DIY tercatat secara terpusat di Dashboard Simpeg, menyajikan data jumlah pegawai, sebaran eselon, dan golongan.',
    suggestedPrompt: 'Berapa jumlah pegawai ASN dan bagaimana persebaran eselon di SIMPEG DIY?',
  },
  {
    id: 'cctv-surveillance',
    title: 'Surveillance Lalu Lintas & Kendaraan Jogja',
    fact: 'Portal IDMC memantau volume lalu lintas kendaraan di Yogyakarta, mendata pergerakan mobil, motor, truk, bus, hingga pejalan kaki yang keluar-masuk wilayah.',
    suggestedPrompt: 'Tampilkan data arah lalu lintas berdasarkan arah dan jenis kendaraan di Jogja.',
  },
  {
    id: 'cctv-titik-pantau',
    title: 'Titik Pemantauan CCTV & ATCS Publik',
    fact: 'Titik kamera CCTV publik dan ATCS terintegrasi memantau kawasan perkotaan, perbatasan, pedestrian Malioboro, hingga pantauan debit sungai di seluruh DIY.',
    suggestedPrompt: 'Sebutkan titik pemantauan CCTV publik dan ATCS yang tercatat di IDMC Pemda DIY.',
  },
  {
    id: 'umkm-marketplace',
    title: 'Aktivitas Penjualan UMKM Marketplace DIY',
    fact: 'IDMC mengintegrasikan data produk UMKM lokal, estimasi pendapatan penjualan, perbandingan unit terjual, serta sebaran kategori produk di marketplace DIY.',
    suggestedPrompt: 'Berapa total produk terjual dan estimasi pendapatan UMKM Marketplace di DIY?',
  },
  {
    id: 'fiber-optic-jaringan',
    title: 'Infrastruktur Jaringan Fiber Optic DIY',
    fact: 'Diskominfo DIY mengelola infrastruktur jaringan fiber optic antar-OPD yang mencakup jaringan kabel udara dan bawah tanah di seluruh wilayah DIY.',
    suggestedPrompt: 'Berapa panjang kabel jaringan fiber optic di Pemda DIY?',
  },
  {
    id: 'ikm-disperindag',
    title: 'Sentra Industri Kecil & Menengah (IKM)',
    fact: 'Dinas Perindustrian dan Perdagangan DIY melalui DATAKU-IKM mendata sentra Industri Kecil dan Menengah serta penyerapan tenaga kerja di seluruh kabupaten/kota.',
    suggestedPrompt: 'Berapa jumlah sentra industri kecil dan menengah (IKM) di DIY?',
  },
  {
    id: 'spbe-arsitektur',
    title: 'Arsitektur & Peta Rencana SPBE DIY',
    fact: 'Pemerintah Daerah DIY menyusun dan mengimplementasikan arsitektur serta peta rencana Sistem Pemerintahan Berbasis Elektronik (SPBE) periode 2023 hingga 2025.',
    suggestedPrompt: 'Tampilkan data urusan bisnis dan aplikasi pada Arsitektur dan Peta Rencana SPBE DIY.',
  },
  {
    id: 'masterplan-smart-province',
    title: 'Masterplan Jogja Smart Province',
    fact: 'Inisiatif Jogja Smart Province memuat berbagai program strategis smart governance, inovasi daerah, serta integrasi layanan digital publik Pemda DIY.',
    suggestedPrompt: 'Apa saja inisiatif dalam Masterplan Jogja Smart Province?',
  },
  {
    id: 'pembangunan-serapan-opd',
    title: 'Capaian & Serapan Anggaran OPD DIY',
    fact: 'Dashboard Pembangunan mencatat evaluasi capaian realisasi anggaran, perangkat daerah (OPD) dengan serapan anggaran terbaik, dan evaluasi deviasi belanja.',
    suggestedPrompt: 'Sebutkan OPD dengan serapan anggaran terbaik dan tertinggi di Pemda DIY.',
  },
]

/** Formats an insight into a polished Markdown message for the assistant (0 emotes) */
export function formatInsightMessage(insight: DynamicInsight): string {
  const encodedPrompt = encodeURIComponent(insight.suggestedPrompt)
  return (
    `**Sekilas Data DIY: ${insight.title}**\n\n` +
    `${insight.fact}\n\n` +
    `Mau tahu lebih lanjut? [Klik di sini: "${insight.suggestedPrompt}"](idmc-prompt:${encodedPrompt})`
  )
}

/**
 * Checks whether an assistant message is a proactive insight card.
 */
export function isInsightMessage(text: string): boolean {
  return typeof text === 'string' && text.includes('Sekilas Data DIY:')
}

/**
 * Checks whether the conversation should be blocked from receiving another proactive insight.
 * Prevents duplicate cards, stacking multiple insights without user reply, etc.
 */
export function hasRecentInsight(messages: Array<{ role: string; text: string }>): boolean {
  if (!messages || messages.length === 0) return false
  const lastMsg = messages[messages.length - 1]
  if (lastMsg && lastMsg.role === 'assistant' && isInsightMessage(lastMsg.text)) {
    return true
  }
  // Check if an insight has already been delivered since the last user message
  let lastUserIdx = -1
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === 'user') {
      lastUserIdx = i
      break
    }
  }
  const messagesSinceUser = lastUserIdx >= 0 ? messages.slice(lastUserIdx + 1) : messages
  return messagesSinceUser.some((m) => m.role === 'assistant' && isInsightMessage(m.text))
}

/**
 * Selects the next unique insight that has NOT yet been displayed in the current conversation.
 * Prevents identical titles from appearing more than once per conversation session.
 */
export function getNextUniqueInsight(
  existingMessages: Array<{ text: string }>,
  storageKey = 'idmc_last_insight_idx',
): DynamicInsight {
  const existingTexts = existingMessages.map((m) => m.text || '')
  const isUnshown = (item: DynamicInsight) =>
    !existingTexts.some((t) => t.includes(item.title) || t.includes(item.suggestedPrompt))

  let currentIdx = 0
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(storageKey)
      if (raw) currentIdx = parseInt(raw, 10) || 0
    }
  } catch {}

  const poolLen = DYNAMIC_INSIGHTS_POOL.length
  let chosenIdx = currentIdx % poolLen
  let chosen = DYNAMIC_INSIGHTS_POOL[chosenIdx]!

  for (let offset = 0; offset < poolLen; offset++) {
    const candidateIdx = (currentIdx + offset) % poolLen
    const candidate = DYNAMIC_INSIGHTS_POOL[candidateIdx]!
    if (isUnshown(candidate)) {
      chosenIdx = candidateIdx
      chosen = candidate
      break
    }
  }

  const nextIdx = (chosenIdx + 1) % poolLen
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(storageKey, String(nextIdx))
    }
  } catch {}

  return chosen
}
