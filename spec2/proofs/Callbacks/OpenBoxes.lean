import Callbacks.Payloads
namespace CallStudy
namespace OpenBoxes
open Principal Interfaces Visible Visible.Shape Slots Slots.Answer Slots.Mode
open Spine (T)

-- Application of the existing unboxed open-choice translation to one
-- constructor slot. Hole 0 is the owner's input, hole 1 the Box parameter.
def box (s : Shape) := nominal 8 [s]
def face (arg result : Shape) := app (atom 9) (app arg result)
def f : Job := ⟨[],[(hole 1,hole 0)],[(hole 1,.chooseNat)],face (hole 0) (box (hole 1))⟩
def pair (l r : Shape) := app (atom 10) (app l r)
def g (t : T) : Job :=
  ⟨[],(hole 0,numeric t)::f.equations,f.needs,
    face (hole 0) (pair (box (hole 1)) (numeric 3))⟩

theorem fPrincipal (A : Algebra) (e ty) :
    (∃ s, publish f = some s ∧ realizes (needs A e) s ty) ↔
    ∃ x, A.receivesNat x ∧ face x (box x) = ty := by
  rw [← Interfaces.principal]
  simp only [admitted,f,List.not_mem_nil,false_implies,implies_true,true_and,and_true,
    solves,act,honors,List.mem_singleton,forall_eq,needs,face,box,nominal,spine]
  constructor
  · rintro ⟨ρ,eq,h,k⟩
    exact ⟨ρ 0,by rwa [← eq],by rwa [eq] at k⟩
  · rintro ⟨x,h,k⟩
    exact ⟨fun _ => x,rfl,h,k⟩

-- asRat(x) is a request from the owner. The established natural in
-- the other arm is a supply only, represented by the residual predicate.
def owner (rs : List T) := FinalCalls.classify [] [] rs none
theorem ownerRule (rs t) : owner rs = .fixed t ↔ rs.min? = some t :=
  FinalCalls.scalarOnly rs t

theorem gPrincipal (A : Algebra) (e ty) :
    (∃ t, owner [3] = .fixed t ∧ ∃ s, publish (g t) = some s ∧ realizes (needs A e) s ty) ↔
    A.receivesNat (numeric 3) ∧ face (numeric 3) (pair (box (numeric 3)) (numeric 3)) = ty := by
  have k (t : T) : owner [3] = .fixed t ↔ 3 = t := by rw [ownerRule]; simp
  simp only [k,exists_eq_left',← Interfaces.principal]
  simp only [admitted,g,f,List.not_mem_nil,false_implies,implies_true,true_and,and_true,
    solves,act,honors,List.mem_singleton,forall_eq,needs,face,pair,box,nominal,spine,numeric]
  constructor
  · rintro ⟨ρ,⟨eq,eq'⟩,h,w⟩
    rw [eq',eq] at h w
    exact ⟨h,w⟩
  · rintro ⟨h,w⟩
    exact ⟨fun _ => numeric 3,⟨rfl,rfl⟩,h,w⟩

-- Sanity check the residual slot predicate against every exact scalar.
theorem fresh : ∀ x : T, select [(scalar,x),(scalar,0)] none = atType x := by decide
theorem sealed : ∀ x : T, select [(rigid,x),(rigid,0)] none = atType x ↔ x = 0 := by decide

-- Recursive data with no callback and no independent destination.
inductive Tree where
  | leaf (t : T)
  | fork (l r : Tree)
  | saved (t : T)
open Destinations Destinations.Expr

def expr : Tree → Expr
  | .leaf t => build rigid (value scalar t)
  | .fork l r => build rigid (fork (expr l) (expr r))
  | .saved t => value rigid t
def sites : Tree → Facts
  | .leaf t => [(scalar,t)]
  | .fork l r => sites l ++ sites r
  | .saved t => [(rigid,t)]

theorem flatten (x : Tree) (d) : gather .joint (expr x) d = some (sites x) := by
  induction x <;> simp_all [gather,expr,sites]

theorem nonempty (x) : sites x ≠ [] := by
  induction x <;> simp_all [sites]

theorem leastTree (x u) (ok : legal (sites x) u) :
    ∃ t, run .joint (expr x) none = atType t ∧
      legal (sites x) t ∧ ∀ v, legal (sites x) v → t ≤ v := by
  obtain ⟨t,h,_⟩ := Slots.complete _ _ (nonempty x) ok
  exact ⟨t,by simp [run,flatten,h],((Slots.chosen ..).mp h).1,fun v => Slots.least _ _ _ h⟩

theorem noSavedConversion (x d t u) (inTree : (rigid,t) ∈ sites x)
    (ok : run .joint (expr x) d = atType u) : t = u := by
  simp [run,flatten] at ok
  exact Slots.lock _ _ _ _ inTree ok

#guard run .joint (expr (.fork (.leaf 0) (.leaf 1))) none == atType 1
#guard run .expectedOnly (expr (.fork (.leaf 0) (.leaf 1))) none == reject
#guard run .joint (expr (.fork (.saved 0) (.leaf 1))) none == reject
#guard run .joint (expr (.fork (.leaf 0) (.saved 1))) none == atType 1
end OpenBoxes
end CallStudy
