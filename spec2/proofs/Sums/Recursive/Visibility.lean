import Sums.Recursive.Demand
namespace Visibility
open ExportCheck
-- Nodes are resolved providers. A handwritten provider or explicit group
-- is an atomic leaf available after its own ordinary source check.
abbrev Graph := List (Nat × Nat)
def rules (g : Graph) : List Rule := g.map fun (x,y) => ([x],y)
def deps (g : Graph) (x : Nat) := close [x] (rules g)

inductive Path (g : Graph) (x : Nat) : Nat → Prop where
  | here : Path g x x
  | step {y z} : Path g x y → (y,z) ∈ g → Path g x z

theorem paths (g : Graph) (x y : Nat) : y ∈ deps g x ↔ Path g x y := by
  have least := closure [x] (rules g)
  constructor
  · apply least.2.2 (Path g x)
    · simp [Path.here]
    · intro r hr prem
      obtain ⟨⟨a,b⟩,e,rfl⟩ := List.mem_map.mp hr
      exact .step (prem a (by simp)) e
  · intro p
    induction p with
    | here => exact least.1 (by simp)
    | @step y z _ e ih =>
      apply least.2.1 ([y],z) (List.mem_map.mpr ⟨(y,z),e,rfl⟩)
      simpa [deps] using ih

def date (g : Graph) (line : Nat → Nat) (x : Nat) :=
  ((deps g x).map line).foldr max 0

theorem before (g : Graph) (line : Nat → Nat) (x t : Nat) :
    date g line x ≤ t ↔ ∀ y, Path g x y → line y ≤ t := by
  have aux (l : List Nat) :
      (l.map line).foldr max 0 ≤ t ↔ ∀ y ∈ l, line y ≤ t := by
    induction l with
    | nil => simp
    | cons a l ih => simp [Nat.max_le,ih]
  simp only [date,aux,paths]

theorem noDelay {g h : Graph} (sub : h ⊆ g) (line : Nat → Nat) (x : Nat) :
    date h line x ≤ date g line x := by
  apply (before ..).mpr
  intro y hy
  apply (before ..).mp (Nat.le_refl (date g line x)) y
  induction hy with
  | here => exact .here
  | step _ e ih => exact .step ih (sub e)

theorem dependency {g : Graph} {x y : Nat} (p : Path g x y) (line : Nat → Nat) :
    date g line y ≤ date g line x := by
  apply (before ..).mpr
  intro z hz
  apply (before ..).mp (Nat.le_refl (date g line x)) z
  induction hz with
  | here => exact p
  | step _ e ih => exact .step ih e

theorem together {g : Graph} {x y : Nat} (p : Path g x y) (q : Path g y x)
    (line : Nat → Nat) : date g line x = date g line y :=
  Nat.le_antisymm (dependency q line) (dependency p line)

-- A handwritten definition at position t needs its callee strictly before
-- t. A generated operation that depends on that provider cannot qualify.
theorem handwrittenBackEdge {g : Graph} {derived hand : Nat}
    (p : Path g derived hand) (line : Nat → Nat) :
    ¬ date g line derived < line hand := by
  exact Nat.not_lt.mpr ((before ..).mp (Nat.le_refl (date g line derived)) hand p)

-- 0 = Payment.Eq, 1 = Account.Eq (handwritten), 2 = Due.Eq.
def line (x : Nat) := x + 1
#guard date [(0,1),(0,2)] line 0 == 3
#guard date [(0,1)] line 0 == 2
#guard date [(0,1),(1,2),(2,1)] line 0 == 3
#guard date [(0,1),(1,2),(2,1)] line 1 == 3
#guard date [(0,1),(0,2)] line 2 == 3
#guard date [(0,1),(0,2)] line 1 == 2
end Visibility
