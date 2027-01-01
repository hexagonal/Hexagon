import Sums.Recursive.Visibility
namespace ConstraintStudy
namespace Groups
open Visibility
-- A distinct ordinal for each completion point. Explicit groups share one
-- ordinal, including any generated members expressly placed in that group.
variable {g : Graph} {pos : Nat → Nat} {explicitEntry : Nat → Prop}
def Valid (g : Graph) (pos : Nat → Nat) (explicitEntry : Nat → Prop) :=
  ∀ x y, explicitEntry x → (x,y) ∈ g →
    (explicitEntry y ∧ pos y = pos x) ∨ date g pos y < pos x

theorem atLeast (g : Graph) (pos : Nat → Nat) (x : Nat) :
    pos x ≤ date g pos x :=
  (before ..).mp (Nat.le_refl (date g pos x)) x .here

theorem atomic (ok : Valid g pos explicitEntry) {x : Nat} (hx : explicitEntry x) :
    date g pos x = pos x := by
  apply Nat.le_antisymm _ (atLeast ..)
  apply (before ..).mpr
  intro y p
  have walk : (explicitEntry y ∧ pos y = pos x) ∨ date g pos y < pos x := by
    induction p with
    | here => exact .inl ⟨hx,rfl⟩
    | @step a b _ e ih =>
      rcases ih with ⟨ha,eq⟩|lt
      · rw [← eq]
        exact ok a b ha e
      · exact .inr (Nat.lt_of_le_of_lt (dependency (.step .here e) pos) lt)
  rcases walk with h|h
  · exact Nat.le_of_eq h.2
  · exact Nat.le_trans (atLeast g pos y) (Nat.le_of_lt h)

theorem compose {x y z : Nat} (p : Path g x y) (q : Path g y z) : Path g x z := by
  induction q with
  | here => exact p
  | step _ e ih => exact .step ih e

theorem wholeCycle (ok : Valid g pos explicitEntry) {x y : Nat}
    (hx : explicitEntry x) (p : Path g x y) (q : Path g y x) :
    explicitEntry y ∧ pos y = pos x := by
  induction p with
  | here => exact ⟨hx,rfl⟩
  | @step a b _ e ih =>
    have back := compose (.step .here e) q
    have prev := ih back
    rcases ok a b prev.1 e with yes|lt
    · exact ⟨yes.1,yes.2.trans prev.2⟩
    · rw [prev.2] at lt
      exact False.elim (handwrittenBackEdge q pos lt)

-- Equality of dates alone misses this circular dependency.
theorem equalDatesInsufficient :
    date [(1,0),(0,1)] id 1 = 1 ∧ date [(1,0),(0,1)] id 0 = 1 ∧
    ¬ Valid [(1,0),(0,1)] id (· = 1) := by
  have eq : date [(1,0),(0,1)] id 1 = 1 := by
    apply Nat.le_antisymm _ (atLeast _ id 1)
    apply (before ..).mpr
    intro y p
    cases p with
    | here => exact Nat.le_refl _
    | step _ e =>
      simp at e
      simp only [id]
      omega
  have pair : date [(1,0),(0,1)] id 0 = date [(1,0),(0,1)] id 1 :=
    together (.step .here (by decide)) (.step .here (by decide)) _
  refine ⟨eq,pair.trans eq,fun h => ?_⟩
  have bad := wholeCycle h (x:=1) (y:=0) rfl (.step .here (by decide))
    (.step .here (by decide))
  exact Nat.zero_ne_one bad.1

theorem singleGroup (g : Graph) (t : Nat) :
    Valid g (fun _ => t) (fun _ => True) :=
  fun _ _ _ _ => .inl ⟨trivial,rfl⟩
end Groups
end ConstraintStudy
