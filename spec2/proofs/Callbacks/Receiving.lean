import Calls.Diamond
import Foundations.FixedSource
namespace CallStudy
namespace Receiving
open Diamond Visible FixedSource Shape

-- The leaf belongs to the receiver. An exact equation may identify it
-- with a type through a signature. Values at a widening site enter the
-- later selection, never this system of equations.
inductive Fact where
  | exactAt (s t : Shape)
  | value (x : Ty)
  | need (c : Cap)
open Fact

def equations (fs : List Fact) : Equations := fs.filterMap fun
  | .exactAt a b => some (a,b)
  | _ => none
inductive Status where
  | inconsistent
  | unknown
  | known (atomId : Nat)
  deriving Repr, DecidableEq
def statusOf (es : Equations) (slot : Shape) : Status :=
  match solve es with
  | .impossible _ => .inconsistent
  | .ok σ _ _ =>
    match act σ slot with
    | atom i => .known i
    | _ => .unknown

def classifyAt (fs : List Fact) := statusOf (equations fs)

theorem known (fs : List Fact) (s : Shape) (i : Nat) :
    classifyAt fs s = .known i ↔
    (∃ ρ, solves ρ (equations fs)) ∧ forced (equations fs) s i := by
  unfold classifyAt statusOf
  cases solve (equations fs) with
  | impossible no => simp [no]
  | ok σ h best =>
    have k : forced (equations fs) s i ↔ act σ s = atom i := by
      refine ⟨fun u => u σ h, fun a ρ v => ?_⟩
      rw [← through ρ σ (best ρ v) s,a]; rfl
    rw [k, and_iff_right (show ∃ ρ, solves ρ (equations fs) from ⟨σ,h⟩)]
    cases e : act σ s <;> simp [e]

theorem bad (fs : List Fact) (s : Shape) :
    classifyAt fs s = .inconsistent ↔ ¬∃ ρ, solves ρ (equations fs) := by
  unfold classifyAt statusOf
  cases solve (equations fs) with
  | impossible no => simp [no]
  | ok σ h _ =>
    have yes : ∃ ρ, solves ρ (equations fs) := ⟨σ,h⟩
    cases e : act σ s <;> simp [yes,e]

theorem order {fs gs : List Fact} (p : fs.Perm gs) (s : Shape) :
    classifyAt fs s = classifyAt gs s := by
  have perm : (equations fs).Perm (equations gs) := p.filterMap _
  have same (ρ : Visible.Sub) : solves ρ (equations fs) ↔ solves ρ (equations gs) := by
    have u (es : Equations) : solves ρ es ↔ ∀ z ∈ es, act ρ z.1 = act ρ z.2 := by
      induction es with
      | nil => simp [solves]
      | cons e es ih => cases e; simp [solves,ih]
    simp only [u,perm.mem_iff]
  have k (i) : classifyAt fs s = .known i ↔ classifyAt gs s = .known i := by
    simp only [known,forced,same]
  have q : classifyAt fs s = .inconsistent ↔ classifyAt gs s = .inconsistent := by
    simp only [bad,same]
  cases a : classifyAt fs s <;> cases b : classifyAt gs s <;> grind

-- These two ways to gain information have different authority.
theorem peer (fs : List Fact) (x : Ty) (s : Shape) :
    classifyAt (value x :: fs) s = classifyAt fs s := by simp [classifyAt,equations]
theorem requirement (fs : List Fact) (c : Cap) (s : Shape) :
    classifyAt (need c :: fs) s = classifyAt fs s := by simp [classifyAt,equations]

-- An additional compatible equation cannot undo an exact destination.
theorem stable {fs gs : List Fact} {s i}
    (u : classifyAt fs s = .known i) (ok : classifyAt (fs ++ gs) s ≠ .inconsistent) :
    classifyAt (fs ++ gs) s = .known i := by
  rw [ne_eq,bad] at ok
  refine (known ..).mpr ⟨Classical.byContradiction ok,fun ρ h => (known .. |>.mp u).2 ρ ?_⟩
  have eq : equations (fs ++ gs) = equations fs ++ equations gs := by simp [equations]
  rw [eq] at h
  exact ((appendEq ..).mp h).1

end Receiving
end CallStudy
