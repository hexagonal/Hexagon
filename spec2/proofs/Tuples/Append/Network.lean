import Tuples.Append.Finish
namespace AppendModel.Net
open Visible Shape Authority Authority.Append

-- Each job represents one statically chosen append occurrence. Distinct
-- jobs may share any number of slots, in either direction. Ordinary
-- equations also encode prefix patterns, projections and aliases.
structure Job where
  src : Shape
  use : Use
  deriving Repr, DecidableEq

def holds (ρ : Sub) (j : Job) := meaning ρ j.src [j.use]
def headAt (ρ : Sub) (j : Job) :=
  choose (act ρ j.src) [Finish.applyUse ρ j.use]
def ready (ρ : Sub) (j : Job) := (headAt ρ j).isSome = true

theorem readyIff (ρ : Sub) (j : Job) :
    ready ρ j ↔ (∃ xs, act ρ j.src = pack xs) ∨
      (∃ xs a, act ρ j.use.result = pack (xs ++ [a])) := by
  rw [ready,Option.isSome_iff_ne_none,headAt,Ne,Finish.complete,Classical.not_not]
  constructor
  · rintro ⟨xs,h⟩
    cases h with
    | input e => exact .inl ⟨_,e⟩
    | result v last m eq =>
      rw [List.mem_singleton.mp m] at eq
      exact .inr ⟨_,_,eq⟩
  · rintro (⟨xs,h⟩|⟨xs,a,h⟩)
    · exact ⟨_,.input h⟩
    · exact ⟨_,.result _ a (List.mem_singleton_self _) h⟩

theorem persists (m : Sharing.MGU ps σ) (h : solves ρ ps) (r : ready σ j) :
    ready ρ j := by
  rw [readyIff] at *
  rcases r with ⟨xs,e⟩|⟨xs,a,e⟩
  · left
    rw [←Sharing.fixed m h j.src,e,mapped]
    exact ⟨_,rfl⟩
  · right
    rw [←Sharing.fixed m h j.use.result,e,mapped,List.map_append]
    exact ⟨_,_,rfl⟩

def emit (σ : Sub) (j : Job) : Equations :=
  equations (act σ j.src) [Finish.applyUse σ j.use] ((headAt σ j).getD [])

theorem step (m : Sharing.MGU ps σ) (r : ready σ j) (ρ : Sub) :
    solves ρ (ps ++ emit σ j) ↔ solves ρ ps ∧ holds ρ j := by
  rw [joined]
  refine and_congr_right fun h => ?_
  obtain ⟨xs,e⟩ := Option.isSome_iff_exists.mp r
  rw [emit,e]
  exact (Append.exact (chooses _ _ _ e) ρ).trans (Finish.restore m h j.src [j.use])

def model (ps : Equations) (js : List Job) (ρ : Sub) :=
  solves ρ ps ∧ ∀ j ∈ js, holds ρ j

-- A partial assignment may leave widths open. It respects every relation
-- for which either side already supplies the width. No solution search.
def partialOK (ps : Equations) (js : List Job) (ρ : Sub) :=
  solves ρ ps ∧ ∀ j ∈ js, ready ρ j → holds ρ j

-- All such partial assignments have to supply every width. Inconsistent
-- equations may satisfy this vacuously, so success also needs a model.
def settled (ps : Equations) (js : List Job) :=
  ∀ ρ, partialOK ps js ρ → ∀ j ∈ js, ready ρ j

def admitted (ps : Equations) (js : List Job) :=
  settled ps js ∧ ∃ ρ, model ps js ρ

theorem permute {ps qs : Equations} (e : ∀ ρ, solves ρ ps ↔ solves ρ qs)
    (p : js.Perm ks) : admitted ps js ↔ admitted qs ks := by
  simp only [admitted,settled,partialOK,model,e,p.mem_iff]

theorem models (m : Sharing.MGU ps σ) (r : ready σ j) (mem : j ∈ js) (ρ : Sub) :
    model (ps ++ emit σ j) (js.erase j) ρ ↔ model ps js ρ := by
  rw [model,step m r,model]
  constructor
  · rintro ⟨⟨h,t⟩,rest⟩
    refine ⟨h,fun k u => ?_⟩
    by_cases same : k = j
    · exact same.symm ▸ t
    · exact rest k ((List.mem_erase_of_ne same).mpr u)
  · exact fun ⟨h,t⟩ => ⟨⟨h,t j mem⟩,fun k u => t k (List.mem_of_mem_erase u)⟩

theorem partials (m : Sharing.MGU ps σ) (r : ready σ j) (mem : j ∈ js) (ρ : Sub) :
    partialOK (ps ++ emit σ j) (js.erase j) ρ ↔ partialOK ps js ρ := by
  rw [partialOK,step m r,partialOK]
  constructor
  · rintro ⟨⟨h,t⟩,rest⟩
    refine ⟨h,fun k u => ?_⟩
    by_cases same : k = j
    · subst k; exact fun _ => t
    · exact rest k ((List.mem_erase_of_ne same).mpr u)
  · exact fun ⟨h,t⟩ => ⟨⟨h,t j mem (persists m h r)⟩,fun k u => t k (List.mem_of_mem_erase u)⟩

theorem settleStep (m : Sharing.MGU ps σ) (r : ready σ j) (mem : j ∈ js) :
    settled (ps ++ emit σ j) (js.erase j) ↔ settled ps js := by
  simp only [settled,partials m r mem]
  constructor
  · intro h ρ ok k u
    by_cases same : k = j
    · subst k; exact persists m ok.1 r
    · exact h ρ ok k ((List.mem_erase_of_ne same).mpr u)
  · exact fun h ρ ok k u => h ρ ok k (List.mem_of_mem_erase u)
end AppendModel.Net
