import Fundamental.BuiltinWidening
import Foundations.Unifier
namespace BindingChoice
open Visible Shape BuiltinWidening K

-- Atoms 0..3 are reserved in this model, unrelated symbols start at 4.
def ty : K → Shape
  | .nat => atom 0
  | .int => atom 1
  | .dec => atom 2
  | .rat => atom 3

-- A written leaf is either a plain binder or a monomorphic one-output
-- pattern whose input and output types are fixed by its declaration.
inductive Leaf where
  | plain (src : Shape)
  | via (src : Shape) (input result : K)

def eqs (out : Shape) : Leaf → Equations
  | .plain s => [(s,out)]
  | .via s a b => [(s,ty a),(ty b,out)]

-- Repeated(a,a) | Split(Nat,Int) with names x and y. Variable 0 is a.
-- The views are written by the author. No annotations on p or the result.
def plain : Equations :=
  eqs (hole 1) (.plain (hole 0)) ++ eqs (hole 1) (.plain (ty nat)) ++
  eqs (hole 2) (.plain (hole 0)) ++ eqs (hole 2) (.plain (ty int))
def left : Equations :=
  eqs (hole 1) (.plain (hole 0)) ++ eqs (hole 1) (.plain (ty nat)) ++
  eqs (hole 2) (.via (hole 0) nat int) ++ eqs (hole 2) (.plain (ty int))
def right : Equations :=
  eqs (hole 1) (.plain (hole 0)) ++ eqs (hole 1) (.via (ty nat) nat int) ++
  eqs (hole 2) (.plain (hole 0)) ++ eqs (hole 2) (.plain (ty int))

theorem ambiguous_intent (ρ : Sub) : ¬ solves ρ plain := by
  simp [plain,eqs,ty,solves,act]; grind

theorem left_exact (ρ : Sub) : solves ρ left ↔
    ρ 0 = ty nat ∧ ρ 1 = ty nat ∧ ρ 2 = ty int := by
  simp [left,eqs,ty,solves,act]; grind

theorem right_exact (ρ : Sub) : solves ρ right ↔
    ρ 0 = ty int ∧ ρ 1 = ty int ∧ ρ 2 = ty int := by
  simp [right,eqs,ty,solves,act]; grind

theorem two_solutions : (∃ ρ, solves ρ left) ∧ (∃ ρ, solves ρ right) := by
  exact ⟨⟨fun i => if i == 2 then ty int else ty nat,by exact ⟨rfl,rfl,rfl,rfl,rfl,trivial⟩⟩,
    ⟨fun _ => ty int,by exact ⟨rfl,rfl,rfl,rfl,rfl,trivial⟩⟩⟩

end BindingChoice
