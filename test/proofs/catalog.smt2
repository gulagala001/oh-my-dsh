; Arithmetic model of the cursor in src/result-reduction/catalog.mjs.
; The query, order and registry are held fixed across a traversal. Each
; matching ordinal is a nonnegative integer. See pbt-tool-contracts.
(set-logic QF_LIA)
(declare-const total Int)
(declare-const offset Int)
(declare-const limit Int)
(declare-const row Int)
(declare-const page Int)
(declare-const next Int)
(define-fun valid () Bool (and (<= 0 offset) (<= offset total) (<= 1 limit 8)))
(define-fun stop () Int (ite (<= (+ offset limit) total) (+ offset limit) total))

; prove catalog-result-count-bounded
(assert (and valid (= page (- stop offset))))
(check-sat)
(assert (or (< page 0) (> page limit) (> (+ offset page) total)))
(check-sat)

; prove catalog-continuation-makes-progress
(assert (and valid (< (+ offset limit) total) (= next (+ offset limit))))
(check-sat)
(assert (or (<= next offset) (>= next total) (distinct next stop)))
(check-sat)

; prove catalog-consecutive-pages-partition
(assert (and valid (< stop total) (= next (+ offset limit))))
(assert (and (<= offset row) (< row total) (< row (+ next limit))))
(check-sat)
(assert (not (xor (and (<= offset row) (< row stop)) (and (<= next row) (< row (+ next limit))))))
(check-sat)

; prove catalog-last-page-is-complete
(assert (and valid (>= (+ offset limit) total) (<= offset row) (< row total)))
(check-sat)
(assert (>= row stop))
(check-sat)
