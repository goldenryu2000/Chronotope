import { describe, expect, it } from 'vitest'
import { nameParts, redact } from './redact'

const hide = (text: string, ...names: string[]) => redact(text, nameParts(names))

describe('redact', () => {
  it('finds a name through its accents and its glottal stops', () => {
    expect(hide('What Ibn Arabi held', 'Ibn ʿArabī')).toBe('What Ibn […] held')
    expect(hide('The Osun-Osogbo grove', 'Ọ̀ṣun')).toBe('The […]-Osogbo grove')
  })

  it('finds what a name turns into', () => {
    expect(hide('Confucian and Neo-Confucianism', 'Confucius')).toBe('[…] and Neo-[…]')
    expect(hide('Socratic, Marxist, Kantian, Platonic', 'Socrates', 'Marx', 'Kant', 'Plato'))
      .toBe('[…], […], […], […]')
    expect(hide('Plato’s politics', 'Plato')).toBe('[…]’s politics')
  })

  it('leaves the words a short name resembles', () => {
    expect(hide('Set defended the barque and set out', 'Set')).toBe('[…] defended the barque and set out')
    expect(hide('A million humans in the marshes', 'Mill', 'Hume', 'Mars'))
      .toBe('A million humans in the marshes')
  })

  it('leaves the ordinary words in a name', () => {
    expect(hide('The sun as queen of the land', 'Sun Goddess of Arinna')).toBe('The sun as queen of the land')
  })

  it('makes one blank of a name in several parts', () => {
    expect(hide('Jean-Jacques Rousseau argued', 'Jean-Jacques Rousseau')).toBe('[…] argued')
  })
})
