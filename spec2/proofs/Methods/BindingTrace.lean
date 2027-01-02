import Methods.Guard
import Implied.Sharing

namespace Dep.Schedule.Every
open Guard
variable {S X K : Type}

-- States can include previously chosen schemes and observations.
-- For each possible step, solve ordinary facts for that step only.
-- A use may ask about the next state, but cannot supply a fact to "body".
structure Step (S X K : Type) where
  body : S → X → Prop
  key : S → X → K
  uses : S → S → List (K → Prop)
  allowed : S → S → Prop

def test (fresh : Bool) (b : Step S X K) (s t : S) :=
  b.allowed s t ∧
    (if fresh then Fresh else Shared) (b.body s) (b.key s) (b.uses s t)

def passes (b : Step S X K) := ∀ s, Fixed (b.body s) (b.key s)

def trace (fresh : Bool) : List (Step S X K) → S → List S → Prop
  | [], _, ts => ts = []
  | _::_, _, [] => False
  | b::bs, s, t::ts => test fresh b s t ∧ trace fresh bs t ts

theorem step {b : Step S X K} (ok : passes b) (s t : S) :
    test true b s t ↔ test false b s t :=
  and_congr_right fun _ => (fixed_iff.mp (ok s)) (b.uses s t)

-- Induction over all bindings. Later observations may depend on earlier
-- results. The same step descriptions must apply in both schedules.
theorem every (bs : List (Step S X K)) (ok : ∀ b ∈ bs, passes b) (s : S) (ts : List S) :
    trace true bs s ts ↔ trace false bs s ts := by
  induction bs generalizing s ts with
  | nil => rfl
  | cons b bs ih =>
    cases ts with
    | nil => rfl
    | cons t ts =>
      exact and_congr (step (ok b (by simp)) s t)
        (ih (fun a ha => ok a (by simp [ha])) t ts)

theorem admission (bs : List (Step S X K)) (ok : ∀ b ∈ bs, passes b) (s : S) :
    (∃ ts, trace true bs s ts) ↔ ∃ ts, trace false bs s ts :=
  exists_congr fun ts => every bs ok s ts

-- The uniform test also covers a risky binding with no function boundary.
theorem ordinary :
    Safe [inner] ∧ ¬ (∀ e ∈ [inner], Fixed e.body e.key) := by
  exact ⟨missed.1, fun h => masked.2.1 (h inner (by simp))⟩

-- An implementation must track which positions changed, not just counts.
theorem counts :
    [true,false].count true = [false,true].count true ∧
    [true,false] ≠ [false,true] := by decide

open ConstraintStudy Visible Visible.Shape
  ConstraintStudy.Cases ConstraintStudy.Sharing ConstraintStudy.Publish

-- 1 = job, 2 = parameter of has. Nominal Job is an atom with no widening.
def job := atom 10

theorem sharedOwner : localMask 2 = true ∧ localMask 3 = false := by decide

open ConstraintStudy.Link ConstraintStudy.Project

#guard read [] [(u,t)] == some ([c,t,u,v],[(u,t)])
#guard read [(t,job)] [(u,t)] == some ([c,job,u,v],[(u,job)])
#guard noLinks [(t,job),(u,vec job)] [(u,t)]
#guard noLinks [(u,vec job),(t,job)] [(u,t)]

theorem early (roots : List Nat) :
    keep [] [2] [] 2 = false ∧ builds roots [(u,job)] = false := by
  exact ⟨by decide, rfl⟩

theorem late (ρ : Sub) :
    Project.fits family ρ (solveLinks family [(t,job),(u,vec job)] [(u,t)]) ↔
      ρ 1 = job ∧ ρ 2 = vec job := by
  rw [←exactAnswers]
  change ((ρ 1 = job ∧ ρ 2 = vec job ∧ True) ∧ links family ρ [(u,t)]) ↔ _
  constructor
  · exact fun h => ⟨h.1.1,h.1.2.1⟩
  rintro ⟨a,b⟩
  refine ⟨⟨a,b,trivial⟩,?_⟩
  intro g h
  obtain rfl := List.mem_singleton.mp h
  change item (ρ 2) = Out.found (ρ 1)
  rw [a,b]; rfl

theorem witness : ∃ ρ : Sub, Project.fits family ρ (solveLinks family [(t,job),(u,vec job)] [(u,t)]) :=
  ⟨fun i => if i = 1 then job else vec job, (late _).mpr ⟨rfl,rfl⟩⟩

theorem written (ρ : Sub) :
    Project.fits family ρ (solveLinks family [(u,vec job),(t,job)] [(u,t)]) ↔
    Project.fits family ρ (solveLinks family [(t,job),(u,vec job)] [(u,t)]) := by
  rw [←exactAnswers,←exactAnswers]
  simp [model,solves,and_comm]

end Dep.Schedule.Every
