import Foundations.Eligibility.Polarity
namespace Eligibility
open Visible Shape Authority Authority.Append AppendModel AppendModel.Net AppendModel.Instances Sign

-- Use the *normalised residual* graph at the binding, before independent
-- instantiations. Keep all remaining first-order equations. Usually the
-- ordinary equations have already been absorbed and ps is empty.
def eqTerms (ps : Equations) := ps.flatMap fun e => [e.1,e.2]
def jobTerms (js : List Job) := js.flatMap fun j => [j.src,j.use.payload,j.use.result]
def inspect (out : Shape) (ps : Equations) (js : List Job) :=
  out :: (eqTerms ps ++ jobTerms js)

def blocked (terms : Types) := terms.flatMap (bad pos)
def protect (fixed : Types) (terms : Types) :=
  fixed ++ (blocked terms).map hole
def roots (fixed : Types) (out : Shape) (ps : Equations) (js : List Job) :=
  protect fixed (inspect out ps js)

def excluded (s : Sub) (k : Nat) (rs : Types) :=
  k ∈ support (Sharing.normal s rs)

theorem excludedIff (s : Sub) (k : Nat) (rs : Types) :
    excluded s k rs ↔ ∃ t ∈ rs, k ∈ fv (act s t) := by
  simp [excluded,support,Sharing.normal]; grind

-- Shared roots include captures, variables already monomorphic and the
-- complete subjects of any requirements needing evidence.
theorem covered (h : ¬ excluded s k (protect fixed ts)) (m : t ∈ ts) :
    cover s k (bad pos t) := by
  intro i u hi
  apply h
  rw [excludedIff]
  exact ⟨hole i,List.mem_append_right _ (List.mem_map.mpr
    ⟨i,List.mem_flatMap.mpr ⟨t,m,u⟩,rfl⟩),hi⟩

theorem regularMGU (p : Principal ps js s) (h : model ps js u) (r : regular u) :
    regular s := by
  intro i
  rw [←edge_act r (s i),p.2 u h i,r i]

-- Painting commutes with positive tuple construction and hence with
-- appending, including for nested tuple payloads and arbitrarily many jobs.
theorem recolour (h : model ps js s) (ok : regular s)
    (safe : ¬ excluded s k (roots fixed out ps js)) :
    model ps js (paint k pos ∘ s) := by
  have move (t : Shape) (m : t ∈ inspect out ps js) :=
    distribute ok k pos t (covered safe m)
  constructor
  · rw [Orders.allEqs]
    intro e mem
    rw [move e.1 (by simp [inspect,eqTerms]; grind),
        move e.2 (by simp [inspect,eqTerms]; grind),
        (Orders.allEqs ..).mp h.1 e mem]
  · intro j mem
    have use (t : Shape) (m : t ∈ [j.src,j.use.payload,j.use.result]) :=
      move t (List.mem_cons_of_mem _ (List.mem_append_right _
        (List.mem_flatMap.mpr ⟨j,mem,m⟩)))
    obtain ⟨xs,a,b⟩ := h.2 j mem
    have e := b j.use (List.mem_singleton_self _)
    unfold matchUse at e
    refine ⟨xs.map (paint k pos),?_,?_⟩
    · rw [use j.src (by simp),a,paint_pack]
    · intro v hv
      rw [List.mem_singleton.mp hv,matchUse,use j.use.result (by simp),
          use j.use.payload (by simp),e,paint_pack,List.map_append]
      rfl

-- At a principal answer, the residual variables are fixed points. The
-- painted solution must factor through this answer. It fixes the same
-- residual variables, so the painted and original answers coincide.
theorem rigid (p : Principal ps js s) (ok : regular s)
    (safe : ¬ excluded s k (roots fixed out ps js)) : paint k pos ∘ s = s := by
  have h := recolour p.1 ok safe
  have idemp := p.2 s p.1
  funext i
  rw [←p.2 _ h i]
  refine (exactSupport ..).mpr ?_
  intro j m
  have e := (exactSupport ..).mp (idemp i) j m
  simp [Function.comp_apply,e,paint]

-- Main result. Every variable appearing negatively or invariantly in
-- the completed result is controlled by a root chosen BEFORE completion.
-- More strongly this holds for all the inspected terms.
theorem safety (p : Principal ps js s) (ok : regular s)
    (m : t ∈ inspect out ps js) (neg : k ∈ bad pos (act s t)) :
    excluded s k (roots fixed out ps js) := by
  apply Classical.byContradiction
  intro free
  have d := distribute ok k pos t (covered free m)
  rw [rigid p ok free] at d
  exact (paint_iff ..).mp d.symm neg

theorem ordinary (p : Principal ps js s) (ok : regular s) (fixed : Types) (out : Shape) :
    bad pos (act s out) ⊆ support (Sharing.normal s (roots fixed out ps js)) :=
  fun _ h => safety p ok (by simp [inspect]) h

theorem already (fixed : Types) (out : Shape) (ps : Equations) (js : List Job) (s : Sub) :
    support (Sharing.normal s fixed) ⊆ support (Sharing.normal s (roots fixed out ps js)) := by
  intro k h
  obtain ⟨t,m,u⟩ := (excludedIff ..).mp h
  exact (excludedIff ..).mpr ⟨t,List.mem_append_left _ m,u⟩
end Eligibility
