; The model covers the shared v1 component protocol at serialized boundaries
; (pbt-component-lease) and the notification indexes (pbt-notifications).
; Integers denote opaque generations. No two active lifetimes share a number.
(set-logic QF_LIA)
(declare-const joined Bool)
(declare-const admitted Bool)
(declare-const released Bool)
(declare-const others Int)
(declare-const revision Int)
(declare-const incoming Int)
(declare-const live Bool)
(declare-const cleaned Bool)
(declare-const replacing Bool)
(define-fun count ((member Bool)) Int (+ others (ite member 1 0)))
(define-fun after-release () Bool (and joined released))
(define-fun selected () Int
  (ite (and admitted (or (= 0 (count joined)) (> incoming revision))) incoming revision))
(define-fun retire () Bool (and live (or replacing (= 0 (count joined)))))
(define-fun retained () Bool (and live (not (and retire cleaned))))
(define-fun start () Bool (and (> (count joined) 0) (not retained)))
(declare-const previous Int)
(declare-const current Int)
(declare-const staged Bool)
(declare-const accepted Bool)
(declare-const callback-ok Bool)
(declare-const keep Bool)
(define-fun delivered () Bool (or callback-ok accepted))
(define-fun retry () Bool (and staged (not delivered)))
(define-fun pending () Bool (and staged delivered keep))
(define-fun remove-owner () Bool (and (= previous current) delivered (not keep)))

; witness duplicate-disposer-evicts-rejoined-owner
; The original Set.delete(owner) removed the rejoined owner as well.
(assert (and joined released (= others 0) (= previous 1) (= current 2)))
(assert (and (= (count false) 0) (> (count after-release) 0)))
(check-sat)

; prove obsolete-release-preserves-rejoined-owner
(assert (and (>= others 0) released))
(check-sat)
(assert (distinct (count joined) (count after-release)))
(check-sat)

; prove last-release-cannot-retire-another-owner
(assert (and (> others 0) joined (not released)))
(check-sat)
(assert (<= (count after-release) 0))
(check-sat)

; prove occupied-revision-never-decreases
(assert (and (>= others 0) (> (count joined) 0) (>= revision 0) (>= incoming 0)))
(check-sat)
(assert (or (< selected revision) (and (not admitted) (distinct revision selected))))
(check-sat)

; prove retirement-and-replacement-never-overlap
(assert (>= others 0))
(check-sat)
(assert (or (and retained start) (and retire (not cleaned) start)
            (and cleaned replacing (> (count joined) 0) (not start))))
(check-sat)

; witness listener-error-after-admission-is-not-retryable
(assert (and staged (not callback-ok) accepted))
(assert (and (not retry) (not callback-ok)))
(check-sat)

; prove notification-retry-index-partitions-admission
(assert staged)
(check-sat)
(assert (or (and retry accepted) (and retry pending)
  (distinct (or retry pending) (or (not delivered) keep))))
(check-sat)

; prove late-delivery-never-removes-replacement
(assert (and (distinct previous current) staged))
(check-sat)
(assert remove-owner)
(check-sat)
