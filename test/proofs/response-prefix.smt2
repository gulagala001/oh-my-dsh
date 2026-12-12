; The matching step in historyPrefix, given matching digests for exactly
; equal framed items. Collision resistance is an assumption. A stored
; boundary of length zero is distinct from the absent sentinel -1.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const prior Int)
(declare-const length Int)
(declare-const previous-max Int)
(declare-const matches Bool)
(declare-const same-owner Bool)
(declare-const confirmed Bool)
(declare-const granted Bool)
(define-fun valid () Bool (and (> n 0) (<= -1 prior) (< prior n) (<= -1 previous-max)
                                (<= previous-max prior) (>= length 0)))
(define-fun eligible () Bool (and same-owner confirmed matches (< length n)))
(define-fun best () Int (ite (and eligible (> length prior)) length prior))
(define-fun selected () Int (ite (and eligible (> length previous-max)) length previous-max))
(define-fun omitted () Int (ite (and granted (>= best 0)) best 0))
(define-fun sent () Int (- n omitted))

; prove continuation-empty-frontier
(assert (and valid (= prior -1)))
(check-sat)
(assert (distinct best (ite eligible length -1)))
(check-sat)

; prove continuation-dominates-every-eligible-boundary
(assert valid)
(check-sat)
(assert (or (< best selected) (< best prior) (and eligible (< best length))))
(check-sat)

; prove continuation-winner-is-never-invented
(assert valid)
(check-sat)
(assert (and (distinct best prior) (or (not eligible) (distinct best length))))
(check-sat)

; prove continuation-strict-prefix-leaves-nonempty-suffix
(assert valid)
(check-sat)
(assert (or (< sent 1) (> sent n) (distinct n (+ sent omitted))))
(check-sat)

; prove continuation-without-lease-sends-all
(assert (and valid (not granted)))
(check-sat)
(assert (< sent n))
(check-sat)

; witness non-strict-prefix-sends-empty-request
(assert (and valid (= n 4) (= length 4) (= prior -1) same-owner confirmed matches granted))
(assert (and (= (- n length) 0) (= sent 4)))
(check-sat)
