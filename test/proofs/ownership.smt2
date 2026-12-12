; Strings model sequences of code units. The length field is a decimal
; rendering, so it contains no colon and equal fields imply equal lengths.
; Test counterparts are pbt-session-ownership and pbt-history-views.
(set-logic QF_SLIA)
(set-option :timeout 5000)
(declare-const a String)
(declare-const b String)
(declare-const c String)
(declare-const d String)
(declare-const p String)
(declare-const q String)
(define-fun old ((owner String) (call String)) String (str.++ owner ":" call))
(define-fun frame ((count String) (owner String)) String (str.++ count ":" owner ":"))
(define-fun lengths () Bool
  (and (not (str.contains p ":")) (not (str.contains q ":"))
    (=> (= p q) (= (str.len a) (str.len b)))))

; witness colon-key-collision
(assert (and (= a "a") (= b "a:b") (= c "b:c") (= d "c")))
(assert (and (distinct a b) (= (old a c) (old b d))))
(check-sat)

; witness prefix-release-crosses-session
(assert (and (= a "a") (= b "a:b") (= d "prepare")))
(assert (and (distinct a b) (str.prefixof (old a "") (old b d))))
(check-sat)

; prove framed-key-is-injective
(assert lengths)
(assert (= (str.++ (frame p a) c) (str.++ (frame q b) d)))
(check-sat)
(assert (or (distinct a b) (distinct c d)))
(check-sat)

; prove release-prefix-owns-whole-session
(assert lengths)
(assert (str.prefixof (frame p a) (str.++ (frame q b) d)))
(check-sat)
(assert (distinct a b))
(check-sat)

; prove fixed-job-kind-has-one-owner
(assert (and (not (str.contains c ":")) (not (str.contains d ":"))))
(assert (= (old a c) (old b d)))
(check-sat)
(assert (or (distinct a b) (distinct c d)))
(check-sat)
