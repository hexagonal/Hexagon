import Foundations.Selection.Boundary
namespace Gains
open Visible Shape Authority AppendModel AppendModel.Net AppendModel.Instances
open Policy Policy.Expr Cuts Eligibility Project

-- With the original equations, decisions, dependencies and external roots
-- fixed, an earlier successful instantiation is still an instantiation.
-- This says nothing about a decision whose owner changes.
theorem relax (c : Cut) (s t : Sub)
    (ok : respects (atBinding false (.select .ref) c) s t) :
    respects (atBinding true (.select .ref) c) s t := by
  refine ⟨?_,ok.2⟩
  intro v m
  exact ok.1 v (List.mem_append_left _ m)

theorem retain (ps : Equations) (c : Cut) (base : Sub) (us : ι → Sub)
    (h : Uses.ValidUses ps c.pending (atBinding false (.select .ref) c).seeds base us) :
    Uses.ValidUses ps c.pending (atBinding true (.select .ref) c).seeds base us := by
  refine ⟨h.1,fun i => ⟨(h.2 i).1,?_⟩⟩
  exact fun x m => (h.2 i).2 x (List.mem_append_left _ m)

def identityTy := fn (hole 0) (hole 0)
def acceptsBoth (fixed : List Nat) :=
  ∃ base, instanceOf fixed base identityTy (fn (atom 20) (atom 20)) ∧
          instanceOf fixed base identityTy (fn (atom 21) (atom 21))

theorem iffFree (fixed : List Nat) : acceptsBoth fixed ↔ 0 ∉ fixed := by
  constructor
  · rintro ⟨base,⟨s,h,e⟩,⟨t,k,d⟩⟩ m
    have a := h 0 (by decide) m
    have b := k 0 (by decide) m
    simp [identityTy,fn,act,a,b] at e d
    grind
  · intro free
    refine ⟨hole,⟨fun _ => atom 20,?_,rfl⟩,⟨fun _ => atom 21,?_,rfl⟩⟩ <;>
      simp [identityTy,fn,fv,free]

def masks (b : Bool) (fixed : Types) :=
    support (atBinding b (select ref) ⟨fixed,false,identityTy,[],[]⟩).seeds

theorem unlocked : acceptsBoth (masks true []) ∧ ¬ acceptsBoth (masks false []) := by
  rw [iffFree,iffFree]; decide

theorem previouslyShared (b : Bool) : ¬ acceptsBoth (masks b [hole 0]) := by
  rw [iffFree]; cases b <;> decide

-- Reading a constrained function component does not make it into a
-- whole right-hand-side function definition, even under an alias.
theorem noDictionary (b : Bool) (e : Expr) (whole : Bool) :
    allow b (.wrap (.select e)) false true whole true = false := by
  simp [allow,direct]

-- A direct finished function can carry its evidence when named at the
-- root, even if the binding gives it two names.
theorem rootAlias (b : Bool) :
    allow b (.wrap .lam) false true true true = true := by
  simp [allow,direct]
end Gains
