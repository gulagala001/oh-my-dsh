; OMAA grokUpdatedTarget and schedule-expiry. Inputs are accepted whole
; seconds and integer UTC milliseconds. Calendar parsing and native queue
; behavior are exercised separately by pbt-grok-schedules.
(set-logic QF_LIA)
(declare-const anchor Int)
(declare-const seconds Int)
(declare-const now Int)
(declare-const later Int)
(define-fun interval () Int (* 1000 seconds))
(define-fun candidate () Int (+ anchor interval))
(define-fun target ((t Int)) Int (+ interval (ite (<= candidate t) t anchor)))
(define-fun instant ((t Int)) Bool (<= (- 62167219200000) t 253402300799999))
(define-fun valid () Bool (and (instant now) (instant anchor) (>= seconds 60) (instant (target now))))
(declare-const view-generation Int)
(declare-const notifications Int)
(declare-const old-at Int)
(declare-const new-at Int)
(declare-const still-owned Bool)
; Every owner change notifies, including removal or a changed deadline.
(define-fun notified () Bool
  (and (>= notifications 0) (=> (= notifications 0) (and still-owned (= old-at new-at)))))
(define-fun old-due () Bool (<= old-at now))
(define-fun still-due () Bool (and still-owned (<= new-at now)))
(define-fun dispatch () Bool (and old-due (= view-generation (+ view-generation notifications))))

; prove grok-target-always-future
(assert valid)
(check-sat)
(assert (<= (target now) now))
(check-sat)

; prove grok-cadence-preserves-a-future-phase
(assert (and valid (< now candidate)))
(check-sat)
(assert (distinct (- (target now) anchor) interval))
(check-sat)

; prove grok-missed-cadence-skips-catchup
(assert (and valid (>= now candidate)))
(check-sat)
(assert (or (<= (target now) candidate) (distinct (- (target now) now) interval)))
(check-sat)

; prove grok-target-monotone-for-later-updates
(assert (and valid (<= now later) (instant later) (instant (target later))))
(check-sat)
(assert (> (target now) (target later)))
(check-sat)

; prove grok-accepted-arithmetic-stays-exact
; A result in the four-digit date range cannot have required an unsafe
; integer product or sum before projection into JS milliseconds.
(assert valid)
(check-sat)
(assert (or (> interval 9007199254740991) (> candidate 9007199254740991) (< candidate (- 9007199254740991))))
(check-sat)

; witness stale-expiry-after-postponement
(assert (and notified (= old-at 5) (= now 10) (= new-at 20) (= notifications 1) still-owned))
(assert (and old-due (not still-due)))
(check-sat)

; prove grok-current-generation-excludes-stale-expiry
(assert (and notified dispatch))
(check-sat)
(assert (not still-due))
(check-sat)
