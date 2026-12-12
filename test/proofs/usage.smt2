; Integer model of measureRowUsage. -1 means absent. All six fields must be
; within the safe-integer range before aggregation. See pbt-metering-monitor.
(set-logic QF_LIA)
(set-option :timeout 5000)
(define-fun max-safe () Int 9007199254740991)
(declare-const i Int)
(declare-const r Int)
(declare-const w Int)
(declare-const o Int)
(declare-const t Int)
(declare-const reason Int)
(define-fun bucket ((x Int)) Bool (and (<= (- 1) x) (<= x max-safe)))
(define-fun present ((x Int)) Bool (>= x 0))
(define-fun zero ((x Int)) Int (ite (present x) x 0))
(define-fun fields () Bool (and (bucket i) (bucket r) (bucket w) (bucket o) (bucket t) (bucket reason)))
(define-fun split () Bool (and (present i) (present r) (present w)))
(define-fun subtotal () Int (+ (zero i) (zero r) (zero w)))
(define-fun lower () Int (+ subtotal (ite (present o) o (zero reason))))
(define-fun valid () Bool (and fields
  (<= lower (ite (present t) t max-safe))
  (=> (and split (present t) (present o)) (= lower t))
  (=> (and (present reason) (present o)) (<= reason o))))
(define-fun input () Int (ite (and (present t) (present o)) (- t o) (ite split subtotal (- 1))))
(define-fun total () Int (ite (present t) t (ite (and (present o) (present input)) (+ input o) (- 1))))

; witness individually-safe-buckets-can-overflow
(assert (and (= i max-safe) (= r 1) (= w 0) (= o 0) (= reason 0) (= t (- 1))))
(assert (and fields (> subtotal max-safe) (not valid)))
(check-sat)

; witness reasoning-beyond-reported-total
(assert (and (= i 3) (= r 0) (= w 0) (= o (- 1)) (= reason 2) (= t 4)))
(assert (and fields (<= subtotal t) (not valid)))
(check-sat)

; prove known-readings-fit-safe-integers
(assert valid)
(check-sat)
(assert (not (and (bucket input) (bucket total) (bucket subtotal) (bucket lower))))
(check-sat)

; prove complete-input-and-output-conserve-total
(assert (and valid (present input) (present o)))
(check-sat)
(assert (distinct total (+ input o)))
(check-sat)

; prove lower-bound-never-overstates-reported-total
(assert (and valid (present total)))
(check-sat)
(assert (> lower total))
(check-sat)

; prove valid-cache-sample-is-bounded
(assert (and valid (> input 0) (present r)))
(check-sat)
(assert (not (and (<= r input) (<= subtotal input) (=> split (= subtotal input)))))
(check-sat)

; prove unknown-input-cannot-invent-cache-denominator
(assert (and valid (not split) (not (and (present t) (present o)))))
(check-sat)
(assert (present input))
(check-sat)

; prove zero-buckets-stay-measured
(assert (and valid (= i 0) (= r 0) (= w 0) (= o 0)))
(check-sat)
(assert (or (distinct input 0) (distinct total 0)))
(check-sat)
