import Foundations.Unifier
namespace ConstraintStudy
namespace Kinds
open Visible Shape

-- 0 is a complete type. n+1 takes a complete argument and leaves n.
-- Heads and variables have independently declared kinds.
structure Sig where
  var : Nat → Nat
  head : Nat → Nat

def kind (k : Sig) : Shape → Option Nat
  | hole i => some (k.var i)
  | atom i => some (k.head i)
  | app f x => match kind k f, kind k x with
    | some (n+1), some 0 => some n
    | _, _ => none

def respects (k : Sig) (ρ : Sub) := ∀ i, kind k (ρ i) = some (k.var i)

-- Includes reflection of kind errors. This lets us check an ordinary MGU.
theorem invariant {k : Sig} {ρ : Sub} (ok : respects k ρ) (s : Shape) :
    kind k (act ρ s) = kind k s := by
  induction s with
  | hole i => exact ok i
  | atom => rfl
  | app f x ih ik => simp only [act,kind,ih,ik]

def trim (xs : List Nat) (σ : Sub) : Sub := fun i => if i ∈ xs then σ i else hole i

theorem keep (xs : List Nat) (σ : Sub) (t : Shape) (h : ∀ i ∈ fv t, i ∈ xs) :
    act (trim xs σ) t = act σ t := by
  induction t with
  | atom => rfl
  | hole i => simp [act,trim,h i (by simp [fv])]
  | app f a ih ik =>
    simp only [act]
    rw [ih (fun i hi => h i (List.mem_append_left _ hi)),
        ik (fun i hi => h i (List.mem_append_right _ hi))]

theorem trimSolves (xs : List Nat) (σ : Sub) (ps : Equations)
    (h : within xs ps) (s : solves σ ps) : solves (trim xs σ) ps := by
  induction ps with
  | nil => trivial
  | cons p ps ih =>
    rcases p with ⟨a,b⟩
    simp only [within,variables,List.mem_append] at h
    exact ⟨by rw [keep xs σ a (by grind),keep xs σ b (by grind)]; exact s.1,
      ih (by unfold within; grind) s.2⟩

inductive Result (k : Sig) (ps : Equations) where
  | no (impossible : ∀ ρ, respects k ρ → ¬ solves ρ ps)
  | yes (σ : Sub) (ok : respects k σ) (sound : solves σ ps)
      (principal : ∀ ρ, solves ρ ps → act ρ ∘ σ = ρ)

def infer (k : Sig) (ps : Equations) : Result k ps :=
  match solve ps with
  | .impossible bad => .no fun ρ _ => bad ρ
  | .ok σ s best =>
    if h : ∀ i ∈ variables ps, kind k (σ i) = some (k.var i) then
      .yes (trim (variables ps) σ) (by
        intro i; unfold trim; split
        · exact h i (by assumption)
        · rfl) (trimSolves _ _ _ (fun _ a => a) s) (by
        intro ρ good; funext i
        simp only [Function.comp_apply,trim]
        split
        · exact best ρ good i
        · rfl)
    else .no (by
      intro ρ ok good; apply h; intro i _
      rw [←invariant ok, best ρ good i, ok i])

end Kinds
end ConstraintStudy
