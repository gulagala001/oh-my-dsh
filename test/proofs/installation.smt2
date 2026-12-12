; The update admission point is the final inventory read inside preflight.
; File locations are opaque source IDs. The host owns the install transaction.
; See pbt-plugin-updates and OMAA pbt-release-updates.
(set-logic QF_LIA)
(declare-const source Int)
(declare-const now-source Int)
(declare-const version Int)
(declare-const now-version Int)
(declare-const target Int)
(declare-const enabled Bool)
(declare-const now-enabled Bool)
(declare-const installed Bool)
(declare-const manageable Bool)
(declare-const approved Bool)
(declare-const automatic Bool)
(declare-const running Bool)
(declare-const opted-in Bool)
(define-fun old-guard () Bool
  (and installed manageable approved (= version now-version) (= enabled now-enabled)
       (or (not automatic) (and opted-in now-enabled (not running)))))
(define-fun admissible () Bool (and old-guard (= source now-source)))
(define-fun next-version () Int (ite admissible target now-version))
(define-fun next-switch () Bool (ite admissible enabled now-enabled))

; witness same-version-source-swap
(assert (and (= source 1) (= now-source 2) (= version 5) (= target 6) old-guard))
(assert (and (not admissible) (distinct target next-version)))
(check-sat)

; prove source-and-version-change-preserve-installed-choice
(assert (or (distinct source now-source) (distinct now-version version)))
(check-sat)
(assert (or admissible (distinct now-version next-version)))
(check-sat)

; prove automated-withdrawal-stops-application
(assert (and automatic (or (not opted-in) running (not now-enabled))))
(check-sat)
(assert (or admissible (distinct now-version next-version)))
(check-sat)

; prove applying-preserves-the-current-switch
(assert (and installed approved))
(check-sat)
(assert (distinct next-switch now-enabled))
(check-sat)

; prove a-fully-approved-pinned-upgrade-can-advance
(assert (and old-guard (= now-source source) (> target version)))
(check-sat)
(assert (<= next-version now-version))
(check-sat)
