; One symbolic transition at each serialized boundary. Generations and file
; identities are assumed unique for the life of a pending request. Concrete
; counterparts are in pbt-codegraph, pbt-temporary-sessions and pbt-feature-clients.
(set-logic QF_LIA)
(declare-const created Int)
(declare-const finished Int)
(declare-const joining Int)
(declare-const leaving Int)
(declare-const timer Int)
(declare-const revision Int)
(declare-const connected Bool)
(declare-const current Bool)
(define-fun legal () Bool
  (and (>= finished 0) (>= created finished) (>= joining 0) (>= leaving 0)
       (<= leaving (+ (- created finished) joining)) (<= 0 timer) (<= timer revision)))
(define-fun busy () Int (- (+ created joining) (+ finished leaving)))
(define-fun expired () Bool (and connected current (= timer revision) (= busy 0)))
(declare-const occupants Int)
(declare-const member Bool)
(declare-const released Bool)
(define-fun remaining () Int (- occupants (ite (and member released) 1 0)))
(define-fun detached () Bool (and released member (= remaining 0)))
(declare-const installed Int)
(declare-const observed Int)
(declare-const closed Bool)
(declare-const matches Bool)
(declare-const owner Int)
(declare-const applicant Int)
(define-fun authorized () Bool (and (not closed) matches (= owner applicant)))
(define-fun remove-dir () Bool (and authorized (= installed observed)))
(declare-const root Bool)
(declare-const child Bool)
(declare-const claim-root Bool)
(define-fun accept () Bool (and (not root) (not child) (or claim-root authorized)))
(define-fun new-root () Bool (or root (and claim-root accept)))
(define-fun new-child () Bool (or child (and (not claim-root) accept)))

; witness old-handshake-timeout-steals-live-connection
(assert (and legal (= created 1) (= finished 1) (= joining 1) (= leaving 0)
             (= timer 1) (= revision 2) connected current))
(assert (and (> busy 0) (not expired)))
(check-sat)

; prove balanced-handshake-owners
(assert legal)
(check-sat)
(assert (or (< busy 0) (> busy (+ created joining))))
(check-sat)

; prove expiration-cannot-close-later-or-busy-generation
(assert (and legal (or (> busy 0) (< timer revision) (not current))))
(check-sat)
(assert expired)
(check-sat)

; prove last-release-removes-exactly-one-dispatcher
(assert (and (>= occupants 1) released member))
(check-sat)
(assert (or (< remaining 0) (distinct detached (= occupants 1))))
(check-sat)

; prove duplicate-withdrawal-keeps-live-replacement
(assert (and (> occupants 0) released (not member)))
(check-sat)
(assert (or detached (distinct remaining occupants)))
(check-sat)

; witness path-is-not-a-directory-identity
(assert (and (= owner 1) (= applicant 1) matches (not closed) (= installed 1) (= observed 2)))
(assert (and authorized (not remove-dir)))
(check-sat)

; prove directory-reuse-prevents-deletion
(assert (or (not matches) closed (distinct owner applicant) (distinct installed observed)))
(check-sat)
(assert remove-dir)
(check-sat)

; prove temporary-id-disjointness-inductive
(assert (not (and root child)))
(check-sat)
(assert (and new-root new-child))
(check-sat)

; prove closed-root-cannot-accept-another-descendant
(assert (and closed (not claim-root) (not child)))
(check-sat)
(assert new-child)
(check-sat)
