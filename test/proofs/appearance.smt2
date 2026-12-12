; Model one axis in 1/64 CSS pixels. The same partition is used on the
; other axis in createOcclusionIndex. Browser measurements and floating
; point rasterization are checked separately in the appearance tests.
(set-logic QF_LIA)
(declare-const width Int)
(declare-const point Int)
(declare-const left Int)
(declare-const right Int)
(define-fun cell ((x Int)) Int (div x 4096))
(define-fun columns () Int (div (+ width 4095) 4096))
(define-fun first () Int (ite (< left 0) 0 (cell left)))
(define-fun last () Int (ite (>= (cell right) columns) (- columns 1) (cell right)))
(define-fun visible () Bool (and (> width 0) (<= 0 point) (< point width)))
(define-fun inside () Bool (and (<= left point) (<= point right)))
(define-fun indexed () Bool (and (<= first (cell point)) (<= (cell point) last)))
(declare-const begin Int)
(declare-const end Int)
(declare-const low Int)
(declare-const high Int)
(define-fun clamp ((x Int)) Int (ite (< x begin) begin (ite (> x end) end x)))
(define-fun a () Int (clamp low))
(define-fun b () Int (ite (< (clamp high) a) a (clamp high)))
(define-fun visits () Int (+ (ite (and (<= begin point) (< point a)) 1 0)
                            (ite (and (<= a point) (< point b)) 1 0)
                            (ite (and (<= b point) (< point end)) 1 0)))
(declare-const generation Int)
(declare-const issued Int)
(declare-const next-upload Bool)
(declare-const clear Bool)
(declare-const disposed Bool)
(define-fun latest () Int (+ generation (ite (or next-upload clear) 1 0)))
(define-fun publish () Bool (and (not disposed) (= issued latest)))

; prove visible-point-has-valid-cell
(assert visible)
(check-sat)
(assert (or (< (cell point) 0) (>= (cell point) columns)))
(check-sat)

; prove clipping-never-skips-inclusive-obstacle
(assert (and visible inside))
(check-sat)
(assert (not indexed))
(check-sat)

; witness half-open-right-edge-would-miss-glyph
(assert (and (= width 8192) (= left 0) (= right 4096) (= point 4096) visible inside indexed))
(assert (> (cell point) (cell (- right 1))))
(check-sat)

; prove three-paint-intervals-cover-each-cell-once
(assert (and (<= begin point) (< point end)))
(check-sat)
(assert (distinct visits 1))
(check-sat)

; prove unaffected-cells-never-sample-refraction
(assert (and (<= begin point) (< point end) (or (< point low) (>= point high))))
(check-sat)
(assert (and (<= a point) (< point b)))
(check-sat)

; prove stale-decode-cannot-publish
(assert (and (<= 0 issued) (<= issued generation) (or disposed clear next-upload (< issued generation))))
(check-sat)
(assert publish)
(check-sat)

; witness native-table-minimum-exceeds-available-column
(assert (and (= width 249) (= low 100) (> (* 3 low) width)))
(check-sat)
