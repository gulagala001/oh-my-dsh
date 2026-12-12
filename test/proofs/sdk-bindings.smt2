; One name at a time. The registry decides admissibility. The catalog only
; partitions the resulting set for the active owner's presentation. The
; pbt-sdk-sections parser checks the renderer separately.
(set-logic QF_LIA)
(declare-const bound Bool)
(declare-const optional Bool)
(declare-const selected Bool)
(declare-const generation Int)
(declare-const observed Int)
(declare-const owner Int)
(declare-const requester Int)
(declare-const force Bool)
(declare-const enabled Bool)
(declare-const finder Bool)
(declare-const cheaper Bool)
(declare-const visible-before Bool)
(declare-const add-on-size Int)
(declare-const common-size Int)
(declare-const old-size Int)
(define-fun current () Bool (and selected (= owner requester) (= generation observed)))
(define-fun reduce () Bool (and enabled finder cheaper))
(define-fun shown () Bool (and bound (or (not optional) (not reduce) force current)))
(define-fun primary () Bool (and shown (not optional)))
(define-fun supplement () Bool (and shown optional))
(define-fun hidden () Bool (and bound (not shown)))
(define-fun active-after () Bool (ite (distinct visible-before supplement) supplement visible-before))
(define-fun omitted-after () Bool (or supplement visible-before))

; prove catalog-disjoint-interfaces
(check-sat)
(assert (or (and primary supplement) (distinct shown (or primary supplement))))
(check-sat)

; prove catalog-partition-preserves-registry
(check-sat)
(assert (or (distinct bound (or primary supplement hidden)) (and hidden (or primary supplement))))
(check-sat)

; prove catalog-selection-expires-on-owner-or-generation-change
(assert (and bound optional reduce (not force) selected (or (distinct owner requester) (distinct generation observed))))
(check-sat)
(assert (not hidden))
(check-sat)

; prove catalog-no-finder-hides-nothing
(assert (and bound optional (not finder)))
(check-sat)
(assert hidden)
(check-sat)

; prove catalog-retirement-reconciles-the-active-presentation
(assert (not (= generation observed)))
(check-sat)
(assert (distinct active-after supplement))
(check-sat)

; prove catalog-disabled-shows-only-currently-bound-tools
(assert (not enabled))
(check-sat)
(assert (distinct (or primary supplement) bound))
(check-sat)

; witness catalog-name-only-selection-after-replacement
(assert (and bound optional reduce selected (= observed 0) (= generation 1) (= owner requester) (not force)))
(assert (and hidden selected))
(check-sat)

; witness catalog-omission-retains-old-bindings
; With append-only sections, absence of an update leaves the old text active.
(assert (and visible-before (not bound) (distinct active-after omitted-after)))
(check-sat)

; witness catalog-full-section-amplification
(assert (and (= common-size 42467) (= old-size 45772) (= add-on-size 3482)))
(assert (and (< add-on-size old-size) (> (+ common-size old-size) (* 2 common-size))))
(check-sat)
