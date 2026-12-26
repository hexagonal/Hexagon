import Std
namespace ViewArity

-- The cache key is fixed to one declaration and one subject position.
-- Can one Boolean component reproduce the observation at all type arguments?
def Shareable {I : Type} (observe : I → Bool) :=
  ∃ saved, ∀ i, saved = observe i

theorem criterion {I : Type} [Nonempty I] (observe : I → Bool) :
    Shareable observe ↔ ∀ i j, observe i = observe j := by
  constructor
  · rintro ⟨_, h⟩ i j
    exact (h i).symm.trans (h j)
  · intro h
    obtain ⟨i⟩ := ‹Nonempty I›
    exact ⟨observe i, h i⟩

-- View of Unit returns (7, 7 == 0), both numerals in the output algebra.
inductive Domain where | natural | modSeven
  deriving DecidableEq, Inhabited

def seven : Domain → Nat
  | .natural => 7
  | .modSeven => 7 % 7

def flag (d : Domain) := seven d == 0

theorem conflict : ¬Shareable flag := by
  intro h
  have eq := (criterion flag).mp h .natural .modSeven
  revert eq
  decide

-- Two arms testing True, the first at Nat and the second at Mod7.
def pick (x y : Bool) := if x then 1 else if y then 2 else 3

theorem observable :
    pick (flag .natural) (flag .modSeven) = 2 ∧
    pick (flag .natural) (flag .natural) = 3 := by decide

-- Restricting evidence to a fixed choice per key avoids this particular conflict.
theorem fixed (d : Domain) : Shareable (fun (_ : Unit) => flag d) :=
  ⟨flag d, fun _ => rfl⟩

-- Component lists survive substitution. Reading the result head afresh need not.
inductive Ty where
  | var | unit | atom | pair (a b : Ty)
  deriving DecidableEq, Repr

def subst (a : Ty) : Ty → Ty
 | .var => a
 | .pair x y => .pair (subst a x) (subst a y)
 | t => t

def split : Ty → List Ty
 | .pair x y => [x,y]
 | t => [t]

def instantiate (cs : List Ty) (t : Ty) := cs.map (subst t)

theorem arity_fixed (cs : List Ty) (t : Ty) :
    (instantiate cs t).length = cs.length := by simp [instantiate]

theorem splitting_late (x y : Ty) :
    (instantiate (split .var) (.pair x y)).length = 1 ∧
    (split (subst (.pair x y) .var)).length = 2 := by
  simp [split, subst, instantiate]

-- Both patterns can have the same view input/output types.
def face : List Ty → Option Ty
  | [t] => some t
  | [x,y] => some (.pair x y)
  | _ => none

theorem lost_information (x y : Ty) :
    face [.pair x y] = face [x,y] ∧ ([.pair x y] : List Ty) ≠ [x,y] := by
  constructor
  · rfl
  · intro e
    have := congrArg List.length e
    simp at this

-- When view(p) = p and build(x,y) = (x,y), equating subject types
-- before reading the face suffices for all component types.
theorem both (x y : Ty) :
    split (subst (.pair x y) .var) = [x,y] ∧
    instantiate (split .var) (.pair x y) ≠ [x,y] := by
  exact ⟨rfl, (lost_information x y).2⟩
end ViewArity
