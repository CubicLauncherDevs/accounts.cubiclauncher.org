'use strict'

var encoder = new TextEncoder()

function toHex(bytes) {
  var hex = ''
  for (var i = 0; i < bytes.length; i++) {
    hex += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16)
  }
  return hex
}

async function solve(challenge, difficulty) {
  var target = '0'.repeat(difficulty)
  var prefix = encoder.encode(challenge)
  var nonce = 0
  var reported = 0

  for (;;) {
    var digits = encoder.encode(String(nonce))
    var input = new Uint8Array(prefix.length + digits.length)
    input.set(prefix, 0)
    input.set(digits, prefix.length)

    var hash = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', input.buffer)))
    if (hash.indexOf(target) === 0) {
      self.postMessage({ type: 'solved', nonce: String(nonce) })
      return
    }

    nonce++
    if (nonce - reported >= 2000) {
      reported = nonce
      self.postMessage({ type: 'progress', attempts: nonce })
    }
  }
}

self.onmessage = function (event) {
  var data = event.data || {}
  if (typeof data.challenge !== 'string' || !data.challenge || !(data.difficulty >= 1)) {
    self.postMessage({ type: 'error', message: 'invalid-challenge' })
    return
  }

  solve(data.challenge, data.difficulty).catch(function (error) {
    self.postMessage({ type: 'error', message: (error && error.message) || 'worker-failed' })
  })
}
