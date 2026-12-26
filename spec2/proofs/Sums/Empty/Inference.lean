import Foundations.Unifier
namespace Zero
open Visible Shape

-- Rigid heads in the published unifier. A free result variable is fresh
-- for every application of the polymorphic eliminator.
def neverT := atom 10
def boolT := atom 11
def pairT (a b : Shape) := app (app (atom 12) a) b
def optionT (a : Shape) := app (atom 13) a
def fromNever (arg context : Shape) (fresh : Nat) (rest : Equations) : Equations :=
  (arg,neverT) :: (hole fresh,context) :: rest

theorem elimEquations (arg ctx : Shape) (fresh : Nat) (ps : Equations) (σ : Sub) :
    solves σ (fromNever arg ctx fresh ps) ↔
    act σ arg = neverT ∧ σ fresh = act σ ctx ∧ solves σ ps := by rfl

-- Every other solution factors through this one, even with arbitrary
-- extra ordinary equalities. This theorem does not select a coverage rule.
theorem explicitPrincipal (arg ctx : Shape) (fresh : Nat) (ps : Equations) :
    let q := fromNever arg ctx fresh ps
    (∀ ρ, ¬ solves ρ q) ∨
    ∃ σ, solves σ q ∧ ∀ ρ, solves ρ q → act ρ ∘ σ = ρ := by
  dsimp only
  cases solve (fromNever arg ctx fresh ps) with
  | impossible h => exact .inl h
  | ok σ g p => exact .inr ⟨σ,g,fun ρ h => funext (p ρ h)⟩

-- The caller may explicitly eliminate an error whose type was open.
-- Both the input and output equations are necessary.
theorem explicitPins (σ : Sub) (out : Shape) :
    solves σ (fromNever (hole 0) out 1 []) ↔
      σ 0 = neverT ∧ σ 1 = act σ out := by simp [elimEquations,act,solves]

-- If the two arms of 'if flag then x else y' are independently
-- permitted to convert an inferred Never to the result, even a simple
-- unqualified scheme need not exist. No subtyping constraints allowed.
def permits (x r : Shape) := x = r ∨ x = neverT
def joinOK (x y r : Shape) := permits x r ∧ permits y r
def instanceOf (x y r a b c : Shape) :=
  ∃ σ, act σ x = a ∧ act σ y = b ∧ act σ r = c

theorem noPlainJoin :
    ¬ ∃ x y r, joinOK x y r ∧
      ∀ a b c, joinOK a b c → instanceOf x y r a b c := by
  rintro ⟨x,y,r,⟨hx,_⟩,best⟩
  have diff : neverT ≠ boolT := by simp [neverT,boolT]
  rcases hx with h|h
  · obtain ⟨σ,left,_,right⟩ := best neverT boolT boolT ⟨.inr rfl,.inl rfl⟩
    exact diff (left.symm.trans ((congrArg (act σ) h).trans right))
  · obtain ⟨σ,left,_,_⟩ := best boolT boolT boolT ⟨.inl rfl,.inl rfl⟩
    subst x
    exact diff left

-- Equations alone permit the ordinary shared input type.
theorem sameBranch (x y r : Shape) (hx : x = r) (hy : y = r) :
    instanceOf (hole 0) (hole 0) (hole 0) x y r :=
  ⟨fun _ => r,hx.symm,hy.symm,rfl⟩

-- Trying to infer an empty error type from omission has the same
-- difficulty. In this model only these positive, strict forms certify it.
def dead : Shape → Bool
  | .atom n => n == 10
  | .app (.app (.atom 12) a) b => dead a || dead b
  | _ => false

theorem cannotInferOmission :
    ¬ ∃ e, dead e ∧ ∀ t, dead t → ∃ σ, act σ e = t := by
  rintro ⟨e,d,general⟩
  obtain ⟨σ,u⟩ := general neverT rfl
  obtain ⟨τ,v⟩ := general (pairT boolT neverT) rfl
  cases e with
  | hole => contradiction
  | atom => simp [act,pairT] at v
  | app => simp [act,neverT] at u

-- Ordinary substitutions can refine an unknown to an empty type.
-- The converse is the crucial safety property for omissions.
theorem stableDead (e : Shape) (σ : Sub) (h : dead e) : dead (act σ e) := by
  induction e using dead.induct with
  | case1 => exact h
  | case2 a b ha hb =>
    simp only [dead,Bool.or_eq_true] at h
    simp only [act,dead,Bool.or_eq_true]
    exact h.imp ha hb
  | case3 => rw [dead] at h <;> simp_all

#guard dead neverT
#guard !dead boolT
#guard !dead (hole 0)
#guard dead (act (fun _ => neverT) (hole 0))
#guard dead (pairT boolT neverT)
#guard !dead (optionT neverT)
#guard dead (pairT (hole 0) (pairT neverT boolT))
end Zero
