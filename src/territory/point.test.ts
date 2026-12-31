import { describe, expect, it } from 'vitest'
import { formatPoint, groundPoint, parsePoint, writePoint } from './point'

describe('parsePoint', () => {
  it.each([
    ['48.21,16.37', { lat: 48.21, lng: 16.37 }],
    ['-13.52,-71.98', { lat: -13.52, lng: -71.98 }],
    ['0,0', { lat: 0, lng: 0 }],
    ['48.208492,16.372081', { lat: 48.21, lng: 16.37 }],
    ['85,180', { lat: 85, lng: 180 }],
  ])('reads %s', (text, point) => {
    expect(parsePoint(text)).toEqual(point)
  })

  it.each([
    null, '', ',', '48.21', '48.21,', ',16.37', '48.21,16.37,3', '48.21 16.37', ' 48.21,16.37',
    '48.21,16.37 ', '48.21,16.37\n', '+48.21,16.37', '4e1,16', '0x10,16', '48.,16', '.5,16', 'NaN,NaN',
    'Infinity,0', '86,0', '-85.01,0', '99,0', '0,180.01', '0,-181', '0,999', '1000,0',
    '48.2084921,16.3', `48.${'2'.repeat(5000)},16`, '<script>,1', '48.21;16.37', '٤٨,١٦',
  ])('refuses %j', (text) => {
    expect(parsePoint(text)).toBeNull()
  })

  it('never writes a negative zero, which would be a second address for one place', () => {
    const point = parsePoint('-0.001,-0.004')!
    expect(Object.is(point.lat, 0) && Object.is(point.lng, 0)).toBe(true)
    expect(writePoint(point)).toBe('0,0')
  })

  it('reads back what it writes', () => {
    const point = groundPoint(-13.51672, -71.97812)!
    expect(parsePoint(writePoint(point))).toEqual(point)
  })
})

it('refuses a press that is nowhere', () => {
  expect(groundPoint(Number.NaN, 1)).toBeNull()
  expect(groundPoint(1, Infinity)).toBeNull()
  expect(groundPoint(10, 190)).toBeNull()
})

it('says a point in hemispheres', () => {
  expect(formatPoint({ lat: -13.52, lng: -71.98 })).toBe('13.52° S, 71.98° W')
  expect(formatPoint({ lat: 48.21, lng: 16.37 })).toBe('48.21° N, 16.37° E')
})
