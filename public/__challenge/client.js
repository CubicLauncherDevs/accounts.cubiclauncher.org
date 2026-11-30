(function () {
  'use strict'

  var dataEl = document.getElementById('pow-data')
  if (!dataEl) return

  var data
  try {
    data = JSON.parse(dataEl.getAttribute('data-payload'))
  } catch {
    return
  }

  var statusEl = document.getElementById('status')
  var detailEl = document.getElementById('detail')
  var retryEl = document.getElementById('retry')
  var barEl = document.getElementById('bar')
  var progressEl = barEl && barEl.parentElement
  var worker = null
  var running = false
  var expected = Math.pow(16, data.difficulty) / 2

  function show(text) {
    statusEl.textContent = text
  }

  function setProgress(value) {
    var percent = Math.max(0, Math.min(99, Math.round(value)))
    barEl.style.width = percent + '%'
    progressEl.setAttribute('aria-valuenow', String(percent))
  }

  function fail(reason) {
    running = false
    show(data.strings.error)
    detailEl.textContent = reason || ''
    retryEl.hidden = false
  }

  function target() {
    var next =
      typeof data.next === 'string' && data.next.charAt(0) === '/' && data.next.charAt(1) !== '/'
        ? data.next
        : '/'
    return next + (window.location.hash || '')
  }

  function verify(nonce) {
    show(data.strings.verifying)

    fetch('/__challenge/verify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ token: data.token, nonce: nonce }),
    })
      .then(function (response) {
        return response.json().then(function (result) {
          return { ok: response.ok && result && result.ok, result: result }
        })
      })
      .then(function (outcome) {
        if (!outcome.ok) {
          throw new Error((outcome.result && outcome.result.reason) || 'verify-failed')
        }
        show(data.strings.success)
        setTimeout(function () {
          window.location.replace(target())
        }, 300)
      })
      .catch(function (error) {
        fail(error && error.message ? error.message : data.strings.error)
      })
  }

  function solve() {
    if (running) return

    running = true
    retryEl.hidden = true
    detailEl.textContent = ''
    setProgress(0)
    show(data.strings.progress)

    if (worker) worker.terminate()

    try {
      worker = new Worker('/__challenge/worker.js')
    } catch (error) {
      fail(error && error.message ? error.message : data.strings.error)
      return
    }

    worker.onmessage = function (event) {
      var message = event.data || {}

      if (message.type === 'progress') {
        var attempts = message.attempts || 0
        setProgress((attempts / expected) * 100)
        show(
          data.strings.progress + ' ' + attempts.toLocaleString() + ' ' + data.strings.attempts,
        )
        return
      }

      if (message.type === 'solved') {
        worker.terminate()
        setProgress(100)
        verify(message.nonce)
        return
      }

      if (message.type === 'error') {
        worker.terminate()
        fail(message.message || data.strings.error)
      }
    }

    worker.onerror = function (event) {
      worker.terminate()
      fail(event.message || data.strings.error)
    }

    worker.postMessage({ challenge: data.challenge, difficulty: data.difficulty })
  }

  retryEl.addEventListener('click', solve)
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && !running) solve()
  })

  solve()
})()
