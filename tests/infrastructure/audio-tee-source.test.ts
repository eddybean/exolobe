import { beforeEach, describe, expect, it, vi } from 'vitest'

const constructed: unknown[] = []

vi.mock('audiotee', () => ({
  AudioTee: class {
    constructor(options: unknown) {
      constructed.push(options)
    }
    on(): void {}
    async start(): Promise<void> {}
    isActive(): boolean {
      return false
    }
  }
}))

const { AudioTeeSource } = await import('../../src/infrastructure/audio/AudioTeeSource')

describe('AudioTeeSource', () => {
  beforeEach(() => {
    constructed.length = 0
  })

  it('除くプロセスを audiotee に渡す', async () => {
    await new AudioTeeSource('/bin/audiotee', [123, 456]).start({ sampleRate: 16_000 })
    expect(constructed).toEqual([{ sampleRate: 16_000, binaryPath: '/bin/audiotee', excludeProcesses: [123, 456] }])
  })

  it('除くものが無ければ excludeProcesses を渡さない', async () => {
    await new AudioTeeSource('/bin/audiotee', []).start({ sampleRate: 16_000 })
    expect(constructed).toEqual([{ sampleRate: 16_000, binaryPath: '/bin/audiotee' }])
  })
})
