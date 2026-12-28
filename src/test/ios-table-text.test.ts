import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// A cross-fade draws the old and the new line on top of each other. XCUITest only
// sees settled screens, so the transition itself is checked in the source.
const view = (name: string) => readFileSync(`apps/ios/App/Views/Table/${name}`, 'utf8')

describe('iOS table status text', () => {
  it('swaps lines in place instead of cross-fading them', () => {
    expect(view('TableView.swift')).not.toContain('.contentTransition(.opacity)')
    const circuit = view('CircuitTable.swift')
    for (const line of ['Text(status)', 'Text(formula)', 'Text(event)', 'Text(formula ??']) {
      const at = circuit.indexOf(line)
      expect(at, line).toBeGreaterThan(-1)
      expect(circuit.slice(at, at + 260), line).toContain('.contentTransition(.identity)')
    }
  })
})
