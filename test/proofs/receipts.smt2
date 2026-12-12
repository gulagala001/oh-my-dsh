; OMAA versioned note responses, draft settings and preset activation.
; Revisions identify a unique persisted state per owner. A change from an
; independent writer has a distinct file revision. No cross-file atomicity
; or permanence of a native effect is assumed.
(set-logic QF_LIA)
(declare-const seen Int)
(declare-const read Int)
(declare-const write Int)
(declare-const current Int)
(declare-const owned Int)
(declare-const backup Int)
(declare-const original-request Int)
(declare-const incoming-request Int)
(declare-const same-preferences Bool)
(declare-const same-plan Bool)
(declare-const same-work Bool)
(declare-const selected Bool)
(declare-const closing Bool)
(declare-const installed Bool)
(declare-const retiring Bool)
(declare-const transitioning Bool)
(declare-const disk Int)
(declare-const provided Int)
(define-fun last () Int 9007199254740991)
(define-fun revision ((n Int)) Bool (<= 0 n last))
(define-fun merge ((a Int) (b Int)) Int (ite (> a b) a b))
(define-fun messages () Bool (and (revision seen) (revision read) (revision write)))
(define-fun read-last () Int (merge (merge seen write) read))
(define-fun write-last () Int (merge (merge seen read) write))
(define-fun after-failure () Int (ite (= current owned) backup current))
(define-fun admissible () Bool (= original-request incoming-request))
(define-fun replay () Bool (and admissible same-preferences same-plan same-work))
(define-fun change () Bool (and admissible (not replay)))
(define-fun enabled () Bool (and selected installed (not closing) (not retiring) (not transitioning)))
(define-fun can-save () Bool (and (revision seen) (= provided seen) (= disk seen) (< seen last) (not closing)))

; witness acknowledgement-arrives-after-newer-read
(assert (and messages (= seen 1) (= write 2) (= read 3)))
(assert (< write write-last))
(check-sat)

; prove cursor-note-arrival-order-independent
(assert messages)
(check-sat)
(assert (distinct read-last write-last))
(check-sat)

; prove cursor-note-no-regression-or-invention
(assert messages)
(check-sat)
(assert (or (< read-last seen) (< read-last write) (< read-last read)
            (and (distinct read-last seen) (distinct read-last read) (distinct read-last write))))
(check-sat)

; prove cursor-delivery-has-room-for-receipt
(assert (and (revision seen) (< seen last) (< (+ seen 1) last)))
(check-sat)
(assert (not (revision (+ seen 2))))
(check-sat)

; witness draft-rollback-loses-later-preferences
(assert (and (= backup 0) (= owned 1) (= current 2)))
(assert (distinct backup after-failure))
(check-sat)

; prove draft-rollback-cannot-displace-replacement
(assert (distinct current owned))
(check-sat)
(assert (distinct after-failure current))
(check-sat)

; prove draft-retry-cannot-start-another-selection
(assert (and same-preferences same-plan same-work))
(check-sat)
(assert change)
(check-sat)

; prove preset-single-revision-winner
(assert can-save)
(check-sat)
(assert (and (= provided (+ seen 1)) (revision (+ seen 1))))
(check-sat)

; prove preset-enabled-implies-live-owner
(assert enabled)
(check-sat)
(assert (or closing retiring transitioning (not installed) (not selected)))
(check-sat)
