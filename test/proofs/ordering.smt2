; Integer interval, ordering, budgeting and counting lemmas. Row IDs are their
; ranks in the database collation. The order is descending in both components.
(set-logic QF_LIA)
(set-option :timeout 5000)
(declare-const a Int)
(declare-const b Int)
(declare-const c Int)
(declare-const x Int)
(declare-const y Int)
(declare-const z Int)
(define-fun positive ((n Int)) Int (ite (> n 0) n 0))
(define-fun minimum ((n Int) (m Int)) Int (ite (< n m) n m))
(define-fun later ((at Int) (id Int) (time Int) (key Int)) Bool
  (or (< at time) (and (= at time) (< id key))))
(define-fun quarters ((n Int)) Int (div (+ n 3) 4))

; prove calls-cursor-transitivity
(assert (and (later a x b y) (later b y c z)))
(check-sat)
(assert (not (later a x c z)))
(check-sat)

; prove calls-cursor-unique-partition
(assert (or (distinct a b) (distinct x y)))
(check-sat)
(assert (= (later a x b y) (later b y a x)))
(check-sat)

; prove overlap-adds-only-uncovered-duration
; Prefix ends at b. The next sorted interval is [x,y] with x >= a.
(assert (and (<= a b) (<= a x) (<= x y)))
(check-sat)
(assert (distinct (+ (- b a) (positive (- y (ite (> b x) b x))))
  (- (+ (- b a) (- y x)) (positive (- (minimum b y) x)))))
(check-sat)

; prove request-budget-respects-both-limits
; a = request limit, b = window, x = output, y = reserve.
(assert (and (>= a 0) (>= b 0) (>= x 0) (>= y 0)))
(define-fun budget () Int (positive (minimum a (- b x y))))
(check-sat)
(assert (not (and (<= 0 budget) (<= budget a) (<= budget (positive (- b x y)))
                  (=> (> budget 0) (<= (+ budget x y) b)))))
(check-sat)

; prove rounded-estimator-subadditive
; Joining halves of a surrogate pair can reduce quarter-token cost.
(assert (and (>= a 0) (>= b 0) (>= c 0) (<= c (+ a b))))
(check-sat)
(assert (> (quarters c) (+ (quarters a) (quarters b))))
(check-sat)

; prove text-estimate-bounded-by-utf8
; a ASCII, b two-byte, c CJK, x other BMP, y supplementary.
(assert (and (>= a 0) (>= b 0) (>= c 0) (>= x 0) (>= y 0)))
(check-sat)
(assert (> (quarters (+ a (* 4 b) (* 4 c) (* 6 x) (* 8 y))) (+ a (* 2 b) (* 3 c) (* 3 x) (* 4 y))))
(check-sat)

; prove maximal-prefix-after-next-codepoint-exceeds-budget
(assert (and (>= a 0) (>= b 0) (>= x 1) (>= y 0) (<= a (* 4 b)) (> (+ a x) (* 4 b))))
(check-sat)
(assert (or (> (quarters a) b) (<= (quarters (+ a x y)) b)))
(check-sat)

; prove fuzzy-search-probe-cannot-miss-qualified-hit
; a distinct bigrams, b matches, c matches in the first probeCount bigrams.
(assert (and (> a 0) (<= b a) (>= (* 4 b) (* 3 a)) (<= 0 c) (<= c b)))
(define-fun probes () Int (+ (- a (div (+ (* 3 a) 3) 4)) 1))
(assert (<= (- b c) (- a probes)))
(check-sat)
(assert (or (= c 0) (< probes 1) (> probes a)))
(check-sat)

; prove task-counter-strict-and-safe
; a highest existing suffix, b saved next, x candidate, y committed next.
(assert (and (>= a 0) (>= b 0) (= x (ite (> b a) b (+ a 1))) (= y (+ x 1)) (<= y 9007199254740991)))
(check-sat)
(assert (not (and (> x a) (>= x b) (> y x) (<= x 9007199254740991))))
(check-sat)

; prove replacement-preserves-other-receipts
(assert (and (>= a 0) (>= b 0) (>= c 0) (= x (+ a b))))
(check-sat)
(assert (distinct (+ (- x b) c) (+ a c)))
(check-sat)
