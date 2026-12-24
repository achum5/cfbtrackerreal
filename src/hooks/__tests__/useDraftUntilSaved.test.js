import { it, expect } from 'vitest'
import { mount, settle } from '../../context/__tests__/providerHarness'
import { useDraftUntilSaved } from '../useDraftUntilSaved'

const page = () => {
  let saved = ['a']
  const app = mount(() => useDraftUntilSaved(saved))
  const add = (pick, ms, fails) => {
    const [picks, keepUntilSaved] = app.v
    const next = [...picks, pick]
    const saving = settle(ms).then(() => {
      if (fails) throw new Error('not saved')
      saved = next
    })
    saving.catch(() => {})
    keepUntilSaved(next, { finally: (done) => saving.then(done, done) })
  }
  return { app, add, picks: () => app.v[0] }
}

it('picks made before the first save finishes build on each other', async () => {
  const { add, picks } = page()
  add('b', 20)
  await settle()
  add('c', 60)
  await settle(30) // the first save is done, the second is not
  expect(picks()).toEqual(['a', 'b', 'c'])
  await settle(50)
  expect(picks()).toEqual(['a', 'b', 'c'])
})

it('a pick that could not be saved goes away again', async () => {
  const { add, picks } = page()
  add('b', 10, true)
  await settle()
  expect(picks()).toEqual(['a', 'b'])
  await settle(30)
  expect(picks()).toEqual(['a'])
})
