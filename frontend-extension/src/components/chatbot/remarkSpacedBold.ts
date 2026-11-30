import type { Parent, PhrasingContent, Root } from 'mdast'
import type { VFile } from 'vfile'

export function remarkSpacedBold() {
  return (tree: Root, file: VFile) => {
    const source = String(file)

    function repair(parent: Parent) {
      for (let index = parent.children.length - 1; index >= 0; index--) {
        const node = parent.children[index]
        if (!node) continue
        if ('children' in node) repair(node)
        if (node.type !== 'text') continue

        // Work only on literal prose. The original slice distinguishes escaped
        // asterisks from delimiters left unmatched by the Markdown parser.
        const start = node.position?.start.offset
        const end = node.position?.end.offset
        if (start === undefined || end === undefined || source.slice(start, end) !== node.value) continue
        const matches = node.value.matchAll(/(?<!\*)\*\*(?!\*)([^*\r\n]+)\*\*(?!\*)/g)
        const replacement: PhrasingContent[] = []
        let cursor = 0
        for (const match of matches) {
          const label = match[1]?.trim()
          if (!label || match[1] === label) continue
          if (match.index > cursor) replacement.push({ type: 'text', value: node.value.slice(cursor, match.index) })
          replacement.push({ type: 'strong', children: [{ type: 'text', value: label }] })
          cursor = match.index + match[0].length
        }
        if (!cursor) continue
        if (cursor < node.value.length) replacement.push({ type: 'text', value: node.value.slice(cursor) })
        parent.children.splice(index, 1, ...replacement)
      }
    }

    repair(tree)
  }
}
