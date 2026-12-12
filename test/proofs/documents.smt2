; iui/test/pbt-document.test.mjs exercises the corresponding DocumentStore
; and StateStorage paths. Distinct JSON values have distinct symbolic IDs.
; The model assumes no digest collision and serialized, durable CAS writes.
(set-logic QF_AUFLIA)
(declare-const old Int)
(declare-const latest Int)
(declare-const expected Int)
(declare-const observed Int)
(declare-const digest Int)
(declare-const written Int)
(declare-const persisted Bool)
(declare-const dirty (Array Int Bool))
(declare-const original (Array Int Int))
(declare-const remote (Array Int Int))
(declare-const draft (Array Int Int))
(declare-const field Int)
(declare-const edited Int)
(declare-const index Int)
(declare-const count Int)
(declare-const ambiguous Bool)
(declare-const same-layout Bool)
(declare-const same-record Bool)
(define-fun max-safe () Int 9007199254740991)
(define-fun can-write ((version Int) (based-on Int)) Bool
  (and (= version based-on) (<= 0 based-on) (< based-on max-safe)))
(define-fun witness () Bool
  (and persisted (= observed (+ expected 1)) (= digest written)))
(define-fun value ((fields (Array Int Bool)) (local (Array Int Int)) (other (Array Int Int))) Int
  (ite (select fields field) (select local field) (select other field)))
(define-fun fits () Bool (and (<= 0 index) (< index count)
  same-record (or (not ambiguous) same-layout)))

; witness unsafe-revision-turns-a-valid-record-unreadable
(assert (and (= old max-safe) (= expected old)))
(assert (and (<= old max-safe) (> (+ old 1) max-safe)))
(check-sat)

; prove every-successor-remains-readable
(assert (can-write latest expected))
(check-sat)
(assert (not (<= 1 (+ latest 1) max-safe)))
(check-sat)

; prove exactly-one-writer-can-commit-an-expected-revision
(assert (can-write latest expected))
(check-sat)
(assert (can-write (+ latest 1) expected))
(check-sat)

; witness accepting-any-newer-revision-acknowledges-a-different-write
(assert (and (= expected 1) (= observed 3) persisted (= written 4) (= digest 4)))
(assert (and (> observed expected) (not witness)))
(check-sat)

; prove uncertain-receipt-cannot-acknowledge-two-commits
(assert (and (can-write latest expected) witness))
(check-sat)
(assert (or (>= observed (+ latest 2)) (not persisted) (distinct digest written)))
(check-sat)

; witness pairing-fresh-revision-with-stale-remote-loses-an-unedited-field
(assert (and (= field 1) (= old 1) (= latest 3) (= expected latest)
  (not (select dirty field)) (= (select original field) 3) (= (select remote field) 4)))
(assert (and (can-write latest expected)
  (distinct (value dirty draft original) (select remote field))))
(check-sat)

; prove merge-preserves-unedited-remote-fields
(assert (and (not (select dirty field)) (distinct field edited)))
(check-sat)
(assert (distinct (value (store dirty edited true) (store draft edited 7) remote)
                  (select remote field)))
(check-sat)

; prove unrelated-receipt-cannot-overwrite-newer-edit
; A receipt clears intent only when the value in the live draft still
; equals the value submitted. All other pending fields remain local.
(assert (and (select dirty field) (distinct (select draft field) (select original field))))
(check-sat)
(assert (distinct (value (store dirty field (distinct (select draft field) (select original field))) draft remote)
                  (select draft field)))
(check-sat)

; witness numeric-selection-alone-retargets-a-reordered-table
(assert (and (= index 0) (= count 2) (not same-record) (not ambiguous)))
(assert (and (<= 0 index) (< index count) (not fits)))
(check-sat)

; prove restoring-a-duplicate-needs-both-record-and-projection
(assert (and (>= count 0) fits))
(check-sat)
(assert (or (< index 0) (>= index count) (not same-record)
            (and ambiguous (not same-layout))))
(check-sat)
