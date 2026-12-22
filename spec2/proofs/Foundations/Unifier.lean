import Foundations.Terms
namespace Visible
open Shape

-- A witness is a solution through which every other solution factors.
inductive Answer (ps : Equations) where
  | ok (σ : Sub) (sound : solves σ ps)
      (principal : ∀ ρ, solves ρ ps → ∀ i, act ρ (σ i) = ρ i)
  | impossible (bad : ∀ ρ, ¬ solves ρ ps)

def transport {ps qs : Equations} (eq : ∀ ρ, solves ρ ps ↔ solves ρ qs) :
    Answer ps → Answer qs
  | .ok σ good best => .ok σ ((eq σ).mp good) (fun ρ h => best ρ ((eq ρ).mpr h))
  | .impossible bad => .impossible (fun ρ h => bad ρ ((eq ρ).mpr h))

def lift {i : Nat} {t : Shape} {ps : Equations} (absent : i ∉ fv t) :
    Answer (applyAll (replace i t) ps) → Answer ((hole i,t)::ps)
  | .impossible bad => .impossible (by
      intro ρ h
      apply bad ρ
      rw [substituted,agrees ρ i t h.1]
      exact h.2)
  | .ok σ good best => .ok (act σ ∘ replace i t) (by
      constructor
      · rw [comp,comp,solved i t absent]
        simp [act,replace]
      · exact (substituted _ _ _).mp good) (by
      intro ρ h j
      have a : act ρ ∘ replace i t = ρ := agrees ρ i t h.1
      have b : act ρ ∘ σ = ρ := funext (best ρ (by rw [substituted,a]; exact h.2))
      change act ρ (act σ (replace i t j)) = ρ j
      rw [← comp,b]
      exact congrFun a j)

inductive Step (xs : List Nat) (ps : Equations) where
  | done (ans : Answer ps)
  | next (ys : List Nat) (qs : Equations) (support : within ys qs)
      (decreases : Prod.Lex (· < ·) (· < ·) (ys.length,size qs) (xs.length,size ps))
      (resume : Answer qs → Answer ps)

def bindVar (xs : List Nat) (s t : Shape) (ps : Equations)
    (covered : within xs ((s,t)::ps)) (i : Nat) (v : Shape)
    (same : (s = hole i ∧ t = v) ∨ (t = hole i ∧ s = v)) : Step xs ((s,t)::ps) := by
  have eq (ρ : Sub) : solves ρ ((hole i,v)::ps) ↔ solves ρ ((s,t)::ps) := by
    simp only [solves]; rcases same with ⟨rfl,rfl⟩|⟨rfl,rfl⟩ <;> grind
  have inside : i ∈ xs ∧ (∀ y ∈ fv v, y ∈ xs) ∧ within xs ps := by
    simp only [within,variables,List.mem_append] at covered ⊢
    rcases same with ⟨rfl,rfl⟩|⟨rfl,rfl⟩ <;> simp [fv] at covered <;> grind
  if e : hole i = v then
    refine .next xs ps inside.2.2 (.right _ ?_) (transport ?_)
    · have := positive s; simp only [size]; omega
    · intro ρ; rw [←eq,e]; simp [solves]
  else if h : i ∈ fv v then
    refine .done (.impossible ?_)
    intro ρ hh
    have opposite := (occurs i v h ρ).2 e
    have agree : ρ i = act ρ v := ((eq ρ).mpr hh).1
    rw [agree] at opposite; exact Nat.lt_irrefl _ opposite
  else
    refine .next (xs.erase i) (applyAll (replace i v) ps) ?_ (.left _ _ ?_)
      (fun ans => transport eq (lift h ans))
    · intro y hy
      rcases reduced ps i v y hy with k|⟨k,ne⟩
      · have ne : y ≠ i := by intro z; subst y; contradiction
        exact (List.mem_erase_of_ne ne).mpr (inside.2.1 y k)
      · exact (List.mem_erase_of_ne ne).mpr (inside.2.2 y k)
    · rw [List.length_erase_of_mem inside.1]
      have := List.length_pos_of_mem inside.1
      omega

def step (xs : List Nat) (ps : Equations) (h : within xs ps) : Step xs ps := by
  cases ps with
  | nil => exact .done (.ok hole trivial (by intros; rfl))
  | cons p ps =>
    rcases p with ⟨s,t⟩
    cases s with
    | hole i => exact bindVar xs _ _ _ h i t (.inl ⟨rfl,rfl⟩)
    | atom a =>
      cases t with
      | hole i => exact bindVar xs _ _ _ h i (atom a) (.inr ⟨rfl,rfl⟩)
      | atom b =>
        if e : a = b then
          subst b
          refine .next xs ps ?_ (.right _ ?_) (transport ?_)
          · simpa [within,variables,fv] using h
          · simp [size,weight]
          · simp [solves]
        else exact .done (.impossible (by simp [solves,act,e]))
      | app => exact .done (.impossible (by simp [solves,act]))
    | app a b =>
      cases t with
      | hole i => exact bindVar xs _ _ _ h i (app a b) (.inr ⟨rfl,rfl⟩)
      | atom => exact .done (.impossible (by simp [solves,act]))
      | app c d =>
        refine .next xs ((a,c)::(b,d)::ps) ?_ (.right _ ?_) (transport ?_)
        · simp only [within,variables,fv,List.mem_append] at *; grind
        · simp only [size,weight]; omega
        · simp [solves,act,and_assoc]

def go (xs : List Nat) (ps : Equations) (h : within xs ps) : Answer ps :=
  match step xs ps h with
  | .done a => a
  | .next ys qs ok _ k => k (go ys qs ok)
termination_by (xs.length, size ps)
decreasing_by assumption

def solve (ps : Equations) : Answer ps := go (variables ps) ps (fun _ h => h)
end Visible
