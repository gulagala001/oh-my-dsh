; rewind/src/boundary.mjs and rewind/test/pbt-rewind.test.mjs.
; Sort finite well-formed closed ranges by start. For a query x, every start
; in the eligible prefix is <= x, every later start is > x. Fractional
; positions are reals. Only search indices are integers.
(set-logic QF_LIRA)
(declare-const x Real)
(declare-const a Real)
(declare-const b Real)
(declare-const end Real)
(declare-const prior Real)
(declare-const seen Bool)
(declare-const lo Int)
(declare-const hi Int)
(declare-const last Int)
(define-fun middle () Int (div (+ lo hi) 2))
(define-fun left () Int (ite (<= middle last) middle lo))
(define-fun right () Int (ite (<= middle last) hi middle))
(define-fun within ((l Int) (h Int)) Bool (and (<= 0 l last) (< last h)))
(define-fun covers ((s Real) (e Real)) Bool (and (<= s x) (<= x e)))
(define-fun max-end () Real (ite (> end prior) end prior))

; prove membership-prefix-base
(assert (and (<= a end) (<= a x)))
(check-sat)
(assert (distinct (covers a end) (<= x end)))
(check-sat)

; prove membership-prefix-induction
(assert (and (<= a end) (<= a x) (= seen (<= x prior))))
(check-sat)
(assert (distinct (or seen (covers a end)) (<= x max-end)))
(check-sat)

; prove membership-suffix-exclusion
(assert (and (< x a) (<= a b end)))
(check-sat)
(assert (covers b end))
(check-sat)

; prove membership-search-decreases
; last is max{i : starts[i] <= x}. Sorted order makes starts[mid] <= x
; equivalent to mid <= last. The guarded loop starts with [0,length).
(assert (and (within lo hi) (< (+ lo 1) hi)))
(check-sat)
(assert (or (not (within left right)) (>= (- right left) (- hi lo))))
(check-sat)

; prove membership-search-finds-last
(assert (and (within lo hi) (>= (+ lo 1) hi)))
(check-sat)
(assert (distinct lo last))
(check-sat)

; witness adjacent-integer-ranges-leave-fractional-gap
(assert (and (= a 0) (= prior 1) (= b 2) (= end 3) (= x 1.5)))
(assert (and (<= b (+ prior 1)) (covers a end) (not (or (covers a prior) (covers b end)))))
(check-sat)
