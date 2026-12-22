import Tuples.Append.Solve

namespace AppendModel.Instances
open Visible Shape Authority Net

-- Closure under type substitution. Appends have no operation choice.
theorem postJob (h : holds ρ j) (u : Sub) : holds (act u ∘ ρ) j := by
  obtain ⟨xs,head,tail⟩ := h
  refine ⟨xs.map (act u),?_,?_⟩
  · rw [comp,head,Append.mapped]
  · intro v m
    rw [Append.matchUse,comp,tail v m,Append.mapped,List.map_append]
    simp [comp]

theorem post (h : model ps js ρ) (u : Sub) : model ps js (act u ∘ ρ) :=
  ⟨Sharing.post h.1 u,fun j m => postJob (h.2 j m) u⟩

def Principal (ps : Equations) (js : List Job) (σ : Sub) :=
  model ps js σ ∧ ∀ ρ, model ps js ρ → ∀ i, act ρ (σ i) = ρ i

theorem existsPrincipal (h : admitted ps js) : ∃ σ, Principal ps js σ := by
  cases Net.run ps js with
  | ok σ _ v best => exact ⟨σ,v,best⟩
  | pending b => exact False.elim (b h.1)
  | impossible b =>
    obtain ⟨ρ,hρ⟩ := h.2
    exact False.elim (b ρ hρ)

-- Roots include captures AND ineligible shared types. They need not be
-- a list of variable identifiers. After unification, fixing a composite
-- also fixes every free component under it.
def same (roots : Types) (base use : Sub) := Sharing.agreeOn roots base use

theorem rootsIff (ts : Types) (s u : Sub) :
    same ts s u ↔ ∀ i ∈ support ts, s i = u i := by
  constructor
  · intro e i m
    obtain ⟨t,h,a⟩ := List.mem_flatMap.mp m
    exact (Sharing.agreeTerm s u t).mp (e t h) i a
  · intro e t h
    exact (Sharing.agreeTerm s u t).mpr fun _ a => e _ (List.mem_flatMap.mpr ⟨t,h,a⟩)

-- Compare one use of the solved scheme with the relational copy. Base
-- is a solution of the original body, even when there are zero uses.
theorem one (p : Principal ps js σ) (b : model ps js base) (ts : Types) (ρ : Sub) :
    (∃ u : Sub, (∀ i ∈ support (Sharing.normal σ ts), u i = base i) ∧
       ρ = act u ∘ σ) ↔ model ps js ρ ∧ same ts ρ base := by
  have fix (s : Sub) (h : model ps js s) (t : Shape) :
      act s (act σ t) = act s t := by
    rw [←comp,show act s ∘ σ = s from funext (p.2 s h)]
  constructor
  · rintro ⟨u,keep,rfl⟩
    refine ⟨post p.1 u,?_⟩
    intro t mem
    rw [comp,←fix base b t]
    exact (rootsIff ..).mpr keep _ (List.mem_map.mpr ⟨t,mem,rfl⟩)
  · rintro ⟨h,k⟩
    refine ⟨ρ,(rootsIff ..).mp ?_,(funext (p.2 ρ h)).symm⟩
    intro v m
    obtain ⟨t,e,rfl⟩ := List.mem_map.mp m
    rw [fix ρ h,fix base b]
    exact k t e

-- An arbitrary predicate on all uses can relate them to one another.
-- The proof leaves the original body check and all pinned types intact.
theorem allUses (p : Principal ps js σ) (ts : Types)
    (context : Sub → (ι → Sub) → Prop) :
    (∃ base us, model ps js base ∧ context base us ∧
      ∀ j, ∃ u : Sub, (∀ i ∈ support (Sharing.normal σ ts), u i = base i) ∧
        us j = act u ∘ σ) ↔
    (∃ base us, model ps js base ∧ context base us ∧
      ∀ j, model ps js (us j) ∧ same ts (us j) base) := by
  apply exists_congr
  intro base
  apply exists_congr
  intro us
  refine and_congr_right fun b => ?_
  simp only [one p b]

-- A use cannot manufacture a missing width if the source was captured.
theorem sharedWidth (ts : Types) (e : same ts ρ base) (j : Job) (h : j.src ∈ ts)
    (m : holds ρ j) : ready base j := by
  obtain ⟨xs,a,_⟩ := m
  exact (readyIff ..).mpr (.inl ⟨xs,(e _ h).symm.trans a⟩)
end AppendModel.Instances
