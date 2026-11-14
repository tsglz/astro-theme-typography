const CJK_CLOSER = /[，。！？；：、]/

interface MdNode {
  type: string
  value?: string
  children?: MdNode[]
}

const BLOCKS = new Set(['paragraph', 'heading', 'tableCell'])
const SKIP = new Set(['inlineCode', 'code', 'math', 'inlineMath'])

/**
 * SmartyPants treats only ASCII . ? ! as sentence endings. A straight quote
 * after a fullwidth comma or period, with more text following, is therefore
 * marked as an opening quote. Reclassify that mark as a closing quote when a
 * quotation is already open.
 */
export function remarkCjkQuotes() {
  return (tree: MdNode) => {
    visitBlocks(tree)
  }
}

function visitBlocks(node: MdNode) {
  if (BLOCKS.has(node.type)) {
    repairBlock(node)
    return
  }
  for (const child of node.children ?? [])
    visitBlocks(child)
}

function repairBlock(block: MdNode) {
  const texts: MdNode[] = []
  collectText(block, texts)
  const state = { open: false, prev: '' }
  for (const text of texts) {
    if (!text.value?.includes('“')) {
      state.prev = lastVisible(text.value ?? '', state.prev)
      if (text.value?.includes('”'))
        state.open = false
      continue
    }
    text.value = repairQuotes(text.value, state)
  }
}

function collectText(node: MdNode, out: MdNode[]) {
  if (SKIP.has(node.type))
    return
  if (node.type === 'text') {
    out.push(node)
    return
  }
  for (const child of node.children ?? [])
    collectText(child, out)
}

function repairQuotes(value: string, state: { open: boolean, prev: string }) {
  let out = ''
  for (const ch of value) {
    let emitted = ch
    if (ch === '“') {
      if (state.open && CJK_CLOSER.test(state.prev)) {
        emitted = '”'
        state.open = false
      }
      else {
        state.open = true
      }
    }
    else if (ch === '”') {
      state.open = false
    }
    out += emitted
    if (!/\s/.test(emitted))
      state.prev = emitted
  }
  return out
}

function lastVisible(value: string, fallback: string) {
  for (let i = value.length - 1; i >= 0; i--) {
    if (!/\s/.test(value[i]))
      return value[i]
  }
  return fallback
}
