import Matching.Coverage.Matrix
namespace BindingGate
open Check Visible

-- One coverage question after solving the surrounding constraints.
structure Site where
  shape : Form
  pattern : Test

def accepts (k : Shape → Bool) (q : Site) :=
  exhaustive q.shape k [⟨q.pattern,false⟩]

theorem complete (k : Shape → Bool) (q : Site) :
    accepts k q ↔ ∀ x : Value k q.shape, q.pattern (trace q.shape x) = true := by
  simp [accepts,exhaustive,gap_iff,anyValue,covers]

def checkAll (ps : Equations) (qs : List Site) : Prop :=
  match solve ps with
  | .impossible _ => False
  | .ok σ _ _ => ∀ q ∈ qs, accepts (admitted σ) q

theorem once (ps : Equations) (qs : List Site) :
    checkAll ps qs ↔ (∃ ρ, solves ρ ps) ∧
      ∀ ρ, solves ρ ps → ∀ q ∈ qs, accepts (admitted ρ) q := by
  unfold checkAll
  cases solve ps with
  | impossible h => exact ⟨False.elim, fun ⟨⟨ρ,r⟩,_⟩ => h ρ r⟩
  | ok σ sol best =>
    refine ⟨fun a => ⟨⟨σ,sol⟩,fun ρ r q m => ?_⟩,fun h => h.2 σ sol⟩
    exact (principal_check ps σ ⟨sol,best⟩ q.shape [⟨q.pattern,false⟩]).mp (a q m) ρ r

-- A function with two parameters and one parameter holding a pair have
-- different arities. Product checking could conceal a partial parameter.
def pair (a b : Site) : Site :=
  ⟨.product a.shape b.shape, fun z => match z with
    | .pair x y => a.pattern x && b.pattern y
    | _ => false⟩

theorem product_criterion (k : Shape → Bool) (a b : Site) :
    accepts k (pair a b) ↔
      (Nonempty (Value k b.shape) → accepts k a) ∧
      (Nonempty (Value k a.shape) → accepts k b) := by
  simp only [complete]
  constructor
  · intro h
    constructor
    · rintro ⟨y⟩ x
      exact (Bool.and_eq_true _ _ |>.mp (h (x,y))).1
    · rintro ⟨x⟩ y
      exact (Bool.and_eq_true _ _ |>.mp (h (x,y))).2
  · rintro ⟨l,r⟩ ⟨x,y⟩
    exact (Bool.and_eq_true _ _).mpr ⟨l ⟨y⟩ x,r ⟨x⟩ y⟩

theorem populated (k : Shape → Bool) (a b : Site)
    (x : Value k a.shape) (y : Value k b.shape) :
    accepts k (pair a b) ↔ accepts k a ∧ accepts k b := by
  rw [product_criterion]
  exact ⟨fun p => ⟨p.1 ⟨y⟩,p.2 ⟨x⟩⟩,fun p => ⟨fun _ => p.1,fun _ => p.2⟩⟩

def impossible : Shape := .atom 10
def normal : Shape := .atom 0
def leftOnly (x y : Shape) : Site :=
  ⟨.choice (.leaf x) (.leaf y), fun z => match z with
    | .left _ => true
    | _ => false⟩
def empty : Site := ⟨.leaf impossible,anyValue⟩
def plain := admitted Shape.hole

theorem left_rule (x y : Shape) (σ : Sub) :
    accepts (admitted σ) (leftOnly x y) ↔ dead (act σ y) = true := by
  rw [complete]
  constructor
  · intro h
    cases e : dead (act σ y) with
    | true => rfl
    | false =>
      have p : admitted σ y = true := by simp [admitted,e]
      exact Bool.noConfusion (h (Sum.inr ⟨(),p⟩))
  · intro h w
    cases w with
    | inl => rfl
    | inr v =>
      have bad : admitted σ y = true := v.property
      simp [admitted,h] at bad

theorem unrelated :
    accepts plain (pair empty (leftOnly normal normal)) ∧
    ¬ accepts plain (leftOnly normal normal) := by
  constructor
  · rw [product_criterion]
    have yes : accepts plain empty := (complete _ _).mpr fun _ => rfl
    refine ⟨fun _ => yes, ?_⟩
    rintro ⟨z⟩
    exact Bool.noConfusion z.property
  · rw [plain,left_rule]; decide

theorem option :
    accepts plain (leftOnly normal impossible) ∧
    ¬ accepts plain (leftOnly impossible normal) := by
  rw [plain,left_rule,left_rule]; decide

theorem never_by_omission :
    ¬ checkAll [] [leftOnly normal (.hole 1)] := by
  rw [once]
  intro h
  have u := h.2 Shape.hole trivial _ (List.mem_singleton_self _)
  rw [left_rule] at u
  contradiction

theorem later_equality :
    checkAll [(.hole 1,impossible)] [leftOnly normal (.hole 1)] := by
  rw [once]
  refine ⟨⟨fun _ => impossible,rfl,trivial⟩,fun ρ h q m => ?_⟩
  rw [List.mem_singleton.mp m,left_rule,h.1]
  rfl
end BindingGate
