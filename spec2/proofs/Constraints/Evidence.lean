import Constraints.Kinds
namespace ConstraintStudy
namespace Evidence
open Visible Shape Kinds
abbrev Cap := Nat
structure Entry where
  provider : Nat
  need : Nat → List Cap
abbrev DB := Nat → Cap → Option Entry
inductive Event where
  | missing (h : Nat) (c : Cap)
  | use (h : Nat) (c : Cap) (provider : Nat)
  | ask (s : Shape) (c : Cap)
  deriving DecidableEq, Repr
open Event

def head : Shape → Option Nat
  | hole _ => none
  | atom h => some h
  | app f _ => head f

def width : Shape → Nat
  | app f _ => width f + 1
  | _ => 0

theorem known (ρ : Sub) {s : Shape} {h : Nat} (e : head s = some h) :
    head (act ρ s) = some h ∧ width (act ρ s) = width s := by
  induction s with
  | hole => cases e
  | atom => exact ⟨e,rfl⟩
  | app f a ih => exact ⟨(ih e).1,congrArg Nat.succ (ih e).2⟩

-- Traverse one spine. Only the root performs selection. At each argument
-- consult its entry at that position. An open spine is one whole residual.
def demands (d : DB) (h i : Nat) (c : Cap) : List Cap :=
  match d h c with
  | none => []
  | some e => e.need i

def plan (d : DB) : Shape → Cap → List Event
  | hole i,c => [ask (hole i) c]
  | atom h,c => match d h c with
    | none => [missing h c]
    | some e => [use h c e.provider]
  | app f a,c => match head f with
    | none => [ask (app f a) c]
    | some h => plan d f c ++ (demands d h (width f) c).flatMap (plan d a)

def fill (d : DB) (ρ : Sub) : Event → List Event
  | ask s c => plan d (act ρ s) c
  | e => [e]

theorem natural (d : DB) (ρ : Sub) (s : Shape) (c : Cap) :
    plan d (act ρ s) c = (plan d s c).flatMap (fill d ρ) := by
  induction s generalizing c with
  | hole => simp [act,plan,fill]
  | atom h => simp only [act,plan]; cases d h c <;> simp [fill]
  | app f a ih ik =>
    cases e : head f with
    | none => simp [plan,e,fill]
    | some h =>
      obtain ⟨hh,ww⟩ := known ρ e
      simp only [act,plan,e,hh,ww,List.flatMap_append,List.flatMap_assoc,
        ih,funext ik]

abbrev Goals := List (Shape × Cap)
def allPlans (d : DB) (gs : Goals) :=
  gs.flatMap fun g => plan d g.1 g.2
def change (ρ : Sub) (gs : Goals) : Goals :=
  gs.map fun g => (act ρ g.1,g.2)

theorem forward (d : DB) (ρ : Sub) (gs : Goals) :
    allPlans d (change ρ gs) = (allPlans d gs).flatMap (fill d ρ) := by
  simp [allPlans,change,List.flatMap_assoc,List.flatMap_map,natural]

-- A qualified answer preserves the entire request trace, including
-- missing evidence. Later acceptance may inspect that trace.
structure Summary (k : Sig) (ps : Equations) (d : DB) (gs : Goals) where
  sub : Sub
  trace : List Event
  kinded : respects k sub
  sound : solves sub ps
  exactTrace : trace = allPlans d (change sub gs)
  factor : ∀ ρ, solves ρ ps → act ρ ∘ sub = ρ ∧
    allPlans d (change ρ gs) = trace.flatMap (fill d ρ)

def qualify (k : Sig) (ps : Equations) (d : DB) (gs : Goals) :
    (∀ ρ, respects k ρ → ¬ solves ρ ps) ⊕' Summary k ps d gs :=
  match infer k ps with
  | .no bad => .inl bad
  | .yes σ ok good best => .inr ⟨σ,_,ok,good,rfl,by
      intro ρ h
      refine ⟨best ρ h,?_⟩
      rw [←forward]
      have idem (s : Shape) : act ρ (act σ s) = act ρ s := by
        rw [←Visible.comp,best ρ h]
      simp [change,Function.comp_def,idem]⟩

-- Output of a conditional Tag instance exposing Frac on its component.
def boxDB : DB := fun h c =>
  if h = 10 ∧ c = 0 then some ⟨7,fun _ => [1]⟩ else none
#guard plan boxDB (app (atom 10) (hole 0)) 0 == [use 10 0 7,ask (hole 0) 1]
#guard plan boxDB (app (hole 1) (hole 0)) 0 == [ask (app (hole 1) (hole 0)) 0]
end Evidence
end ConstraintStudy
