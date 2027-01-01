import Implied.Items
namespace ConstraintStudy
namespace Project
open Visible Shape Link
inductive Answer where
  | failed
  | residual (sub : Sub) (pending : Links)
def fits (d : Family) (ρ : Sub) : Answer → Prop
  | .failed => False
  | .residual σ rs => act ρ ∘ σ = ρ ∧ links d ρ rs

-- All input equations must already be genuine equalities. Every
-- non-final pass retires at least one link. Never recurse on type size.
def solveLinks (d : Family) (ps : Equations) (ls : Links) : Answer :=
  match solve ps with
  | .impossible _ => .failed
  | .ok σ _ _ =>
    match _h : pass d σ ls with
    | none => .failed
    | some q =>
      if _e : q.eqs = [] then .residual σ (applyAll σ q.rest)
      else solveLinks d (q.eqs ++ ps) q.rest
termination_by ls.length
decreasing_by
  have := count d σ ls q _h
  have ne := List.length_pos_iff.mpr _e
  omega

theorem append (ρ : Sub) (a b : Equations) :
    solves ρ (a ++ b) ↔ solves ρ a ∧ solves ρ b := by
  induction a with
  | nil => simp [solves]
  | cons p a ih => rcases p with ⟨u,v⟩; simp [solves,ih,and_assoc]

theorem transport (d : Family) (ρ σ : Sub) (fix : act ρ ∘ σ = ρ) (ls : Links) :
    links d ρ (applyAll σ ls) ↔ links d ρ ls := by
  have idem (s : Shape) : act ρ (act σ s) = act ρ s := by rw [←comp,fix]
  simp [links,applyAll]; grind

theorem back {ps : Equations} {σ ρ : Sub} (good : solves σ ps)
    (fix : act ρ ∘ σ = ρ) : solves ρ ps := by
  induction ps with
  | nil => trivial
  | cons pair ps ih =>
    rcases pair with ⟨s,t⟩
    have h := congrArg (act ρ) good.1
    rw [←comp,←comp,fix] at h
    exact ⟨h,ih good.2⟩

-- Each solution factors through the resulting ordinary unifier and
-- satisfies exactly the remaining links. An unpublishable relation
-- can have solutions. Eligibility for export is a separate check.
theorem exactAnswers (d : Family) (ps : Equations) (ls : Links) (ρ : Sub) :
    model d ρ ps ls ↔ fits d ρ (solveLinks d ps ls) := by
  rw [solveLinks]
  split
  · rename_i bad _; simp [model,fits,bad ρ]
  · rename_i σ good best _
    have fixed : solves ρ ps ↔ act ρ ∘ σ = ρ :=
      ⟨fun h => funext (best ρ h),back good⟩
    split
    · rename_i hp
      simp only [fits,model,iff_false]
      rintro ⟨ok,lsat⟩
      have h := (passExact d ρ σ (fixed.mp ok) ls).mp lsat
      rw [hp] at h; exact h
    · rename_i q hp
      split
      · rename_i z
        constructor
        · rintro ⟨ok,a⟩
          have f := fixed.mp ok
          have b := (passExact d ρ σ f ls).mp a
          rw [hp] at b
          exact ⟨f,(transport _ _ _ f _).mpr b.2⟩
        · rintro ⟨f,a⟩
          refine ⟨fixed.mpr f,(passExact d ρ σ f ls).mpr ?_⟩
          rw [hp]
          exact ⟨by rw [z]; trivial,(transport _ _ _ f _).mp a⟩
      · rename_i z
        have lt : q.rest.length < ls.length := by
          have := count d σ ls q hp
          have := List.length_pos_iff.mpr z
          omega
        rw [←exactAnswers d (q.eqs ++ ps) q.rest ρ]
        by_cases ok : solves ρ ps
        · simp [model,append,ok,passExact d ρ σ (fixed.mp ok) ls,hp,holds]
        · simp [model,append,ok]
termination_by ls.length

theorem reorder (d : Family) (ps : Equations) {ls rs : Links}
    (same : ls.Perm rs) (ρ : Sub) :
    fits d ρ (solveLinks d ps ls) ↔ fits d ρ (solveLinks d ps rs) := by
  rw [←exactAnswers,←exactAnswers]
  simp only [model,links,same.mem_iff]
end Project
end ConstraintStudy
