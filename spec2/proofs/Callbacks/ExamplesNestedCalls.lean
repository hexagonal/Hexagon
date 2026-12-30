import Callbacks.Owners
namespace CallStudy
namespace ExamplesNestedCalls
open Spine Spine.Expr Signals Visible
-- 0 Nat, 1 Int, 2 Dec, 3 Rat. A source is a type, not a numeric value.
def mapped := unfinished ⟨2,[]⟩
def checksum := unfinished ⟨1,[1]⟩
def rats (p : Expr) := run true p (some 3)
def rat (p : Expr) := run false p (some 3)

-- The only two callbacks here compute the identity. The first publishes
-- its shared variable before body inference. The other forwards in a body.
def via (eqs : Equations) (e : Expr) := do
  if ← link eqs a b then some (linked e) else some (deferred e)
#guard (via applyId mapped).bind rats == some 3
#guard (via applyFresh mapped).bind rats == none
#guard (via applyId checksum).bind rat == none
#guard (via applyFresh checksum).bind rat == some 3

-- A completed node retains its raw answer.
#guard (match plan false (linked (done 0)) with | .ready (some 0) => true | _ => false)
#guard run false (linked (done 0)) (some 1) == some 1
#guard rats (linked (done 2)) == none
#guard rats (linked (completed mapped)) == none
#guard rats (completed (fixed 3 mapped)) == some 3
#guard rat (linked (completed checksum)) == some 3
#guard rat (fixed 1 checksum) == some 3
#guard rat (fixed 3 checksum) == none
#guard rats (linked (merge (done 0) mapped)) == some 3
#guard rats (merge mapped (done 3)) == some 3
#guard run true (merge mapped (done 3)) none == none
#guard rats (merge mapped (done 2)) == none
#guard run false (merge checksum (done 3)) none == some 3
#guard rat (merge checksum (done 3)) == none
#guard rat (merge (done 3) checksum) == none

-- The exact gain from early scalar conversion in a fresh vector.
theorem construction : ∀ x t : T,
    (run true (unfinished ⟨x,[]⟩) (some t) = some t ∧
     run true (completed (unfinished ⟨x,[]⟩)) (some t) = none) ↔
       x = 2 ∧ t = 3 := by decide

-- A diagonal counterexample to delaying every scalar until after the body.
theorem reader : ∀ x t : T, x < t →
    run false (unfinished ⟨x,[x]⟩) (some t) = none ∧
    run false (completed (unfinished ⟨x,[x]⟩)) (some t) = some t := by decide

-- A limit of k hops differs from ordinary inference at k+1, on both sides.
def limited (s : Bool) (budget depth : Nat) (e : Expr) (d : T) :=
  if depth ≤ budget then run s (chain depth e) (some d)
  else run s (completed e) (some d)
theorem cutoff (k : Nat) :
    rats (chain (k+1) mapped) = some 3 ∧ limited true k (k+1) mapped 3 = none ∧
    rat (chain (k+1) checksum) = none ∧ limited false k (k+1) checksum 3 = some 3 := by
  simp only [rats,rat,limited,Nat.not_succ_le_self,ite_false,run,arbitraryDepth]
  decide

-- Regrouping of homogeneous merges, at the level of types only.
def plus (s : Bool) (p q : Option T) :=
  p.bind fun x => q.bind fun y => joinAt s x y
theorem assoc : ∀ s p q r, plus s (plus s p q) r = plus s p (plus s q r) := by
  have h : ∀ (s : Bool) (x y z : T), plus s (joinAt s x y) (some z) =
      plus s (some x) (joinAt s y z) := by decide
  intro s p q r
  specialize h s
  cases p <;> cases q <;> cases r <;> simp [plus] at * <;> apply h
theorem regroup (s p q r d) : run s (merge (merge p q) r) d = run s (merge p (merge q r)) d := by
  simp only [run,plan,joint,combine]
  exact assoc s (useAt s (plan s p) d) (useAt s (plan s q) d) (useAt s (plan s r) d)

-- A carried slot of the outer parameter, via two unrelated uses.
def ask (s : Bool) (x y : Nat) : Simple.Graph 4 :=
  ⟨s,[(0,1),(1,2),(0,3)],fun _ => [],fun i =>
    if i = 2 then [x] else if i = 3 then [y] else [],fun i => decide (i = 0)⟩
def answers (g : Simple.Graph 4) := (Simple.run g).map List.ofFn
#guard answers (ask false 1 2) == some [1,1,1,1]
#guard answers (ask false 2 1) == some [1,1,1,1]
#guard answers (ask true 2 3) == none
#guard answers (ask true 3 2) == none
#guard answers {ask true 2 3 with ask := fun i => if i = 0 then [1] else (ask true 2 3).ask i} == some [1,1,1,1]
#guard answers {ask true 2 3 with input := fun _ => false,low := fun _ => [1]} == some [1,1,1,1]
end ExamplesNestedCalls
end CallStudy
