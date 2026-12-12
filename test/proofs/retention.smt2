; The remaining checkpoints form a subset at each retirement. Their
; earliest referenced change index therefore moves right or stays fixed.
; pbt-retention compares the implementation at discrete byte boundaries.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const old Int)
(declare-const new Int)
(declare-const position Int)
(declare-const low Int)
(declare-const high Int)
(declare-const probe Int)
(declare-const goal Int)
(declare-const retained Int)
(declare-const removed Int)
(declare-const cost Int)
(declare-const budget Int)
(declare-const spent Int)
(declare-const write Int)
(declare-const report Int)
(declare-const removed-loose Int)
(declare-const removed-packed Int)
(declare-const dry Bool)
(declare-const durable Bool)
(declare-const published Bool)
(define-fun offsets () Bool (<= 0 old new position n))
(define-fun candidates () Bool (and (<= 1 low goal high n) (<= low probe high) (< low high)))
(define-fun enough () Bool (>= probe goal))
(define-fun lo () Int (ite enough low (+ probe 1)))
(define-fun hi () Int (ite enough probe high))
(define-fun recovered () Bool (and durable published))
(define-fun remaining () Int (- retained removed))
(define-fun live () Int (ite (> remaining 0) cost 0))
(define-fun confirmed () Int (ite dry 0 (+ removed-loose removed-packed)))

; prove retention-change-offset-composition
(assert offsets)
(check-sat)
(assert (distinct (- (- position old) (- new old)) (- position new)))
(check-sat)

; prove retention-change-offset-preserves-tail
(assert offsets)
(check-sat)
(assert (or (< (- position new) 0) (> (- position new) (- position old))
            (distinct (- (- n new) (- position new)) (- n position))))
(check-sat)

; prove retention-prefix-preserves-minimal-solution
(assert candidates)
(check-sat)
(assert (not (<= lo goal hi)))
(check-sat)

; prove retention-prefix-step-shortens-search
(assert (and candidates (< probe high)))
(check-sat)
(assert (>= (- hi lo) (- high low)))
(check-sat)

; prove retention-shared-hash-stays-charged
(assert (and (<= 0 removed retained) (> cost 0)))
(check-sat)
(assert (or (and (< removed retained) (distinct live cost))
            (and (= removed retained) (distinct live 0))))
(check-sat)

; prove retention-pack-write-fits
(assert (and (<= 0 spent budget) (<= 1 write (- budget spent))))
(check-sat)
(assert (> (+ spent write) budget))
(check-sat)

; prove retention-dry-run-cannot-report-released-data
(assert (and dry (>= removed-loose 0) (>= removed-packed 0)))
(check-sat)
(assert (distinct confirmed 0))
(check-sat)

; prove recovery-journal-requires-both-acknowledgments
(assert (or (not durable) (not published)))
(check-sat)
(assert recovered)
(check-sat)

; witness retention-last-pack-crosses-limit
(assert (and (= spent 10) (= write 10) (= budget 15)))
(assert (and (< spent budget) (> (+ spent write) budget)))
(check-sat)

; witness retention-dry-reclamation
(assert (and dry (= removed-loose 17) (= removed-packed 0) (= report removed-loose)))
(assert (distinct confirmed report))
(check-sat)
