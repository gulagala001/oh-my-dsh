; Arithmetic model for src/task-context.mjs, src/context/core.mjs and
; src/context/input-budget.mjs. Exercised on real messages by pbt-preparation.
; One result acknowledges one outstanding call of the same ID.
(set-logic QF_LIA)
(set-option :timeout 5000)
(declare-const pending Int)
(declare-const calls Int)
(declare-const replies Int)
(declare-const first Int)
(declare-const next Int)
(declare-const seq Int)
(declare-const old-ref Bool)
(declare-const new-ref Bool)
(declare-const lo Int)
(declare-const hi Int)
(declare-const best Int)
(declare-const cost Int)
(declare-const budget Int)
(declare-const extra Int)
(define-fun mid () Int (div (+ lo hi) 2))
(define-fun candidates () Bool (and (<= 1 lo) (<= lo hi)))
(define-fun tokens ((quarters Int)) Int (div (+ quarters 3) 4))
(define-fun crosses ((cursor Int)) Int (ite (and (<= first cursor) (< cursor next)) 1 0))
(define-fun at ((cursor Int)) Bool (ite (< cursor next) old-ref new-ref))

; Induct over prefixes, for an arbitrary ID. "replies" counts only matched
; results, so an orphan cannot prepay a later call. "others" counts pending
; occurrences of all other IDs. A wrapper and its result are one event.
(declare-const event-id Int)
(declare-const tracked-id Int)
(declare-const starts Bool)
(declare-const others Int)
(define-fun related () Bool (= event-id tracked-id))
(define-fun consumes () Bool (and (not starts) related (> pending 0)))
(define-fun pending-next () Int
  (ite related (ite starts (+ pending 1) (ite (> pending 1) (- pending 1) 0)) pending))
(define-fun calls-next () Int (+ calls (ite (and related starts) 1 0)))
(define-fun replies-next () Int (+ replies (ite consumes 1 0)))
(define-fun accounting ((n Int) (c Int) (r Int)) Bool (and (<= 0 r c) (>= n 0) (= n (- c r))))

; witness one-result-does-not-close-duplicate-calls
(assert (and (= calls 2) (= replies 1) (= pending (- calls replies))))
; A set drops the ID on the first reply to either call.
(assert (and (> replies 0) (> pending 0)))
(check-sat)

; witness session-wide-reference-filter-drops-new-read
(assert (and (= first 0) (= next 2) (= seq 3) old-ref (not new-ref)))
(assert (and (or old-ref new-ref) (not (at seq))))
(check-sat)

; prove acknowledgement-preserves-nonnegative-balance
(assert (and (>= pending 0) (>= calls 0) (<= 0 replies (+ pending calls))))
(check-sat)
(assert (< (- (+ pending calls) replies) 0))
(check-sat)

; prove call-accounting-empty-base
(assert (and (= pending 0) (= calls 0) (= replies 0)))
(check-sat)
(assert (not (accounting pending calls replies)))
(check-sat)

; prove call-accounting-induction
(assert (accounting pending calls replies))
(check-sat)
(assert (not (accounting pending-next calls-next replies-next)))
(check-sat)

; prove balanced-cut-closes-every-occurrence
; A map has a key exactly when its count is positive. Others is the
; nonnegative sum over the remaining keys *after* the transition.
(assert (and (accounting pending calls replies) (>= others 0)))
(assert (not (or (> pending-next 0) (> others 0))))
(check-sat)
(assert (or (distinct calls-next replies-next) (distinct others 0)))
(check-sat)

; prove unmatched-reply-never-prepays-a-future-call
(assert (and (accounting pending calls replies) related (not starts) (= pending 0)))
(check-sat)
(assert (or (distinct pending-next 0) (distinct replies-next replies)))
(check-sat)

; prove reuse-does-not-reclassify-a-closed-call
(assert (and (<= 0 first seq) (< first next)))
(check-sat)
(assert (or (and (< seq next) (distinct (at seq) old-ref))
            (and (>= seq next) (distinct (at seq) new-ref))))
(check-sat)

; prove interval-sweep-step
; A prepared span [first,next] blocks precisely cuts first..next-1.
; The difference array contributes +1 on first and -1 on next. Add the
; identity over all spans. It also holds for singleton spans.
(assert (and (<= 0 first next) (>= seq 0)))
(check-sat)
(assert (distinct (crosses seq)
  (- (+ (crosses (- seq 1)) (ite (= seq first) 1 0)) (ite (= seq next) 1 0))))
(check-sat)

; prove appending-complete-json-elements-cannot-reduce-cost
; For fixed framing, inserting a complete element adds nonnegative weight.
; The delimiter prevents a new surrogate pair across a string boundary.
(assert (and (>= cost 0) (>= extra 0)))
(check-sat)
(assert (> (tokens cost) (tokens (+ cost extra))))
(check-sat)

; prove affordable-prefix-search-shrinks
(assert candidates)
(check-sat)
(assert (or (< mid lo) (> mid hi)
            (>= (- hi mid) (+ 1 (- hi lo)))
            (>= (- mid lo) (+ 1 (- hi lo)))))
(check-sat)

; prove affordable-prefix-search-preserves-optimum
; best is the greatest feasible width (0 when nothing fits). For a monotone
; meter the midpoint is admissible exactly when its width is at most best.
(assert (and candidates (<= (- lo 1) best hi) (>= cost 0) (>= budget 0)))
(assert (= (<= cost budget) (<= mid best)))
(check-sat)
(assert (ite (<= cost budget)
  (not (<= mid best hi))
  (not (<= (- lo 1) best (- mid 1)))))
(check-sat)

; prove duplicate-window-skips-cannot-hide-a-fit
; If a rejected whole window contains fewer messages than the requested
; width, all widths at least as large as that complete tail have the same cost.
(assert (and candidates (<= 1 calls mid) (>= budget 0) (> cost budget)))
(assert (=> (<= calls best) (<= cost budget)))
(check-sat)
(assert (> best (- calls 1)))
(check-sat)

; witness arbitrary-cost-is-not-monotone
; Three possible suffix costs (full, one dropped, empty). Only the middle
; one fits. A binary search which rejects an expensive empty suffix loses it.
(assert (and (= cost 8) (= extra 3) (= pending 7) (= budget 4)))
(assert (and (> cost budget) (<= extra budget) (> pending budget)))
(check-sat)
