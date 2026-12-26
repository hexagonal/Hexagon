import Matching.Coverage.Matrix
namespace BindingCoverage
open Check Visible

-- An independent view adds an output axis to the abstract shape space.
-- A variable as its only subpattern does not test that axis.
def fstT : Trace → Trace
  | .pair x _ => x
  | x => x

def liftRow (r : Row) : Row := ⟨r.wins ∘ fstT,r.guarded⟩

theorem priority (rows : List Row) (x y : Trace) :
    covers (rows.map liftRow) (.pair x y) = covers rows x := by
  unfold covers; rw [List.any_map]; rfl

theorem unchanged (f g : Form) (k : Shape → Bool) (inhabited : Value k g)
    (rows : List Row) (p : Test) :
    gap (.product f g) k (rows.map liftRow) (p ∘ fstT) = none ↔
    gap f k rows p = none := by
  rw [gap_iff,gap_iff]
  constructor
  · intro h x hp
    have z := h (x,inhabited) hp
    rwa [trace,priority] at z
  · intro h z
    obtain ⟨x,y⟩ := z
    simp only [Function.comp_apply,trace,fstT,priority]
    exact h x

theorem completeness (f g : Form) (k : Shape → Bool) (ex : Value k g)
    (rows : List Row) :
    exhaustive (.product f g) k (rows.map liftRow) ↔ exhaustive f k rows :=
  unchanged f g k ex rows anyValue

theorem redundancy (f g : Form) (ex : Value structural g) (rows : List Row)
    (p : Test) : shadowed (.product f g) (rows.map liftRow) (p ∘ fstT) ↔
                 shadowed f rows p :=
  unchanged f g structural ex rows p

-- One bit for 'zero or other'. The identity view could be arbitrary
-- from the checker's point of view. A repeated test under the separate
-- view can lose the shadowing diagnosis even though the author knows
-- the view returns the original value.
def bit : Form := .choice (.leaf (.atom 1)) (.leaf (.atom 1))
def zero : Test
  | .left _ => true
  | _ => false
def second : Test
  | .pair _ y => zero y
  | _ => false
def above : List Row := [⟨zero,false⟩]

theorem correlation :
    shadowed bit above zero ∧
    ¬ shadowed (.product bit bit) (above.map liftRow) second ∧
    (∀ x, second (.pair x x) = zero x) := by
  refine ⟨?_,?_,fun _ => rfl⟩ <;> unfold shadowed <;> decide
end BindingCoverage
