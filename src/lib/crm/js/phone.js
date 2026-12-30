// ===========================================================================
// MALHAR REALTY CRM — Contact numbers and country codes
// Indian numbers are saved as 10 digits, all others as +<country code><number>.
// ===========================================================================

/** ISO country + dial code. Where a code is shared, the main country comes first. */
const DIAL =
  'IN91 AE971 SA966 QA974 KW965 OM968 BH973 US1 CA1 GB44 AU61 SG65 NZ64 DE49 ' +
  'AF93 AL355 DZ213 AS1684 AD376 AO244 AI1264 AG1268 AR54 AM374 AW297 AT43 AZ994 BS1242 BD880 BB1246 BY375 BE32 BZ501 ' +
  'BJ229 BM1441 BT975 BO591 BA387 BW267 BR55 BN673 BG359 BF226 BI257 KH855 CM237 CV238 KY1345 CF236 TD235 CL56 CN86 ' +
  'CO57 KM269 CG242 CD243 CK682 CR506 CI225 HR385 CU53 CW599 CY357 CZ420 DK45 DJ253 DM1767 DO1809 EC593 EG20 SV503 ' +
  'GQ240 ER291 EE372 SZ268 ET251 FK500 FO298 FJ679 FI358 FR33 GF594 PF689 GA241 GM220 GE995 GH233 GI350 GR30 GL299 ' +
  'GD1473 GP590 GU1671 GT502 GN224 GW245 GY592 HT509 HN504 HK852 HU36 IS354 ID62 IR98 IQ964 IE353 IL972 IT39 JM1876 ' +
  'JP81 JO962 RU7 KZ7 KE254 KI686 KR82 KP850 KG996 LA856 LV371 LB961 LS266 LR231 LY218 LI423 LT370 LU352 MO853 MG261 ' +
  'MW265 MY60 MV960 ML223 MT356 MH692 MQ596 MR222 MU230 MX52 FM691 MD373 MC377 MN976 ME382 MS1664 MA212 MZ258 MM95 ' +
  'NA264 NR674 NP977 NL31 NC687 NI505 NE227 NG234 NU683 MK389 MP1670 NO47 PK92 PW680 PS970 PA507 PG675 PY595 PE51 ' +
  'PH63 PL48 PT351 PR1787 RE262 RO40 RW250 KN1869 LC1758 PM508 VC1784 WS685 SM378 ST239 SN221 RS381 SC248 SL232 ' +
  'SX1721 SK421 SI386 SB677 SO252 ZA27 SS211 ES34 LK94 SD249 SR597 SE46 CH41 SY963 TW886 TJ992 TZ255 TH66 TL670 TG228 ' +
  'TK690 TO676 TT1868 TN216 TR90 TM993 TC1649 TV688 UG256 UA380 UY598 UZ998 VU678 VE58 VN84 VG1284 VI1340 YE967 ZM260 ZW263'
const POPULAR = 14

let names = null
try { names = new Intl.DisplayNames(['en'], { type: 'region' }) } catch (e) { /* very old browser: show the ISO code */ }

export const COUNTRIES = DIAL.split(' ').map((x) => ({
  iso: x.slice(0, 2),
  dial: x.slice(2),
  name: (names && names.of(x.slice(0, 2))) || x.slice(0, 2),
  flag: String.fromCodePoint(...[...x.slice(0, 2)].map((ch) => 0x1f1a5 + ch.charCodeAt(0)))
}))
export const POPULAR_COUNTRIES = COUNTRIES.slice(0, POPULAR)
export const OTHER_COUNTRIES = COUNTRIES.slice(POPULAR).sort((a, b) => a.name.localeCompare(b.name))
export const INDIA = COUNTRIES[0]

export const countryByIso = (iso) => COUNTRIES.find((c) => c.iso === iso) || INDIA

/**
 * Split a saved or pasted number into its country and local digits.
 * `country` is null when the number does not say (e.g. half typed).
 */
export function splitMobile(v) {
  const raw = String(v || '').trim()
  let d = raw.replace(/\D/g, '')
  let abroad = raw.startsWith('+')
  if (!abroad && d.startsWith('00')) { abroad = true; d = d.slice(2) }
  if (!abroad) {
    if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
    if (d.length === 10) return { country: INDIA, number: d }
    if (d.length < 11 || d.startsWith('0')) return { country: null, number: d }
  }
  // Longest matching code wins: +1876 is Jamaica, not the United States.
  let country = null
  for (const c of COUNTRIES) if (d.startsWith(c.dial) && (!country || c.dial.length > country.dial.length)) country = c
  return { country, number: country ? d.slice(country.dial.length) : d }
}

/** Number as it is saved, or '' when it is not a valid number for that country. */
export function joinMobile(country, number) {
  let d = String(number || '').replace(/\D/g, '')
  // The 0 dialled inside a country is not part of the number (Italy keeps it).
  if (country.iso !== 'IT') d = d.replace(/^0+/, '')
  if (country.iso === 'IN') return /^[6-9]\d{9}$/.test(d) ? d : ''
  const full = country.dial + d
  return d.length >= 4 && full.length >= 8 && full.length <= 15 ? '+' + full : ''
}

/** Contact number for display: +91 98765 43210, +971 501234567; anything unclear as entered. */
export function fmtMobile(v) {
  const { country, number } = splitMobile(v)
  if (!country || !number) return String(v || '').trim()
  const split = country.iso === 'IN' && number.length === 10
  return `+${country.dial} ${split ? number.slice(0, 5) + ' ' + number.slice(5) : number}`
}

/** Link that dials this number, with its country code. */
export function telUrl(v) {
  const { country, number } = splitMobile(v)
  return 'tel:' + (country ? '+' + country.dial : '') + number
}

/** Link that opens a WhatsApp chat with this number. */
export function whatsappUrl(v) {
  const { country, number } = splitMobile(v)
  const d = (country ? country.dial : '') + number
  return d.length < 8 ? '' : 'https://wa.me/' + d
}
