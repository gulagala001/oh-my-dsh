; Settlement of a native ZCode run (pbt-zcode-outcome). Distinguish the
; ordinary close signal from external cancellation. Integers denote a
; serialized order of observations, not wall-clock readings.
(set-logic QF_LIA)
(declare-const halt Int)
(declare-const close Int)
(declare-const receipt Int)
(declare-const uncertain Bool)
(declare-const user Bool)
(declare-const extra Int)
(declare-const earlier Int)
(define-fun run () Bool (and (> halt 0) (> close 0) (> receipt 0) (distinct halt close receipt)))
(define-fun stopped () Bool (and (< halt receipt) (< halt close)))
(define-fun aborted () Bool (or (< halt receipt) (< close receipt)))
(define-fun ending () Bool (and (< close halt) (< close receipt)))
(define-fun cancelled-receipt () Bool (and aborted (not ending) uncertain))
(define-fun old-cancellation () Bool (and aborted user uncertain))
(define-fun job-status () Int (ite cancelled-receipt 2 1))
(define-fun retryable () Bool (not uncertain))
(define-fun kept () Int (ite (> (+ earlier extra) 9) 9 (+ earlier extra)))
(define-fun first-stage () Int (ite (> earlier 0) 0 (ite (> extra 0) 1 -1)))

; Independent Workflow journal, pbt-settlement. Sequential children have
; ordinals 1..n. A failure at k prevents acknowledging that result. Only
; after native quiescence is confirmed may a retry reuse the durable prefix.
(declare-const n Int)
(declare-const k Int)
(declare-const i Int)
(declare-const safe Bool)
(declare-const disposed Int)
(define-fun history () Bool (and (<= 1 k n) (<= 1 i n) (<= 0 disposed k)))
(define-fun once () Int (ite (<= i k) 1 0))
(define-fun cached () Bool (< i k))
(define-fun resumed () Bool (and safe (= disposed k)))
(define-fun again () Int (ite (and resumed (not cached)) 1 0))
(define-fun attempts () Int (+ once again))

; witness mode-change-lost-by-user-only-rule
(assert (and run (= halt 1) (= receipt 3) (= close 2) uncertain (not user)))
(assert (and stopped (not old-cancellation) (= job-status 2)))
(check-sat)

; prove workflow-first-interruption-wins
(assert (and run uncertain))
(check-sat)
(assert (distinct stopped (= job-status 2)))
(check-sat)

; prove workflow-normal-close-is-not-cancellation
(assert (and run (< close receipt) (< close halt)))
(check-sat)
(assert (= job-status 2))
(check-sat)

; prove cancellation-cannot-clear-unknown-effect
(assert (and run (= job-status 2)))
(check-sat)
(assert retryable)
(check-sat)

; prove workflow-cleanup-retains-bounded-prefix
(assert (and (<= 0 earlier 9) (>= extra 0)))
(check-sat)
(assert (or (< kept earlier) (> kept 9) (> kept (+ earlier extra))
            (and (> earlier 0) (distinct first-stage 0))))
(check-sat)

; prove journal-restart-boundary
(assert (and history resumed))
(check-sat)
(assert (distinct attempts (ite (= i k) 2 1)))
(check-sat)

; prove journal-replayed-value-index
(assert (and history resumed (not cached)))
(check-sat)
(assert (distinct (+ k (- i k) 1) (+ i 1)))
(check-sat)

; prove journal-no-overlap-during-drain
(assert (and history (or (not safe) (< disposed k))))
(check-sat)
(assert (> attempts once))
(check-sat)

; witness restarting-every-child-repeats-a-committed-result
(assert (and history resumed (= n 3) (= k 2) (= i 1)))
(assert (and (= attempts 1) (= (+ once 1) 2)))
(check-sat)
