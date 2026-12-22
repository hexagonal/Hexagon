import Foundations.Eligibility.Later
namespace Eligibility.Uses
open Visible Shape Authority Authority.Append AppendModel AppendModel.Net AppendModel.Instances Sign

-- Ordinary check after resolution: keep the captured types, evidence
-- subjects and already shared types, plus exactly the variables with a
-- forbidden occurrence in the final result. Compare simultaneous uses.
def Required (s : Sub) (fixed : Types) (out : Shape) :=
  support (Sharing.normal s fixed) ++ bad pos (act s out)

theorem includes (p : Later.PrincipalAt ps js P s) (ok : regular s)
    (h : Later.Keeps (roots fixed out ps js) P) :
    Required s fixed out ⊆ support (Sharing.normal s (roots fixed out ps js)) := by
  intro k m
  rcases List.mem_append.mp m with e|e
  · exact already fixed out ps js s e
  · exact Later.safety p ok h (by simp [inspect]) e

-- Each actual use factors through the original principal solution, fixing
-- every parameter that the after-resolution test would demand. Existing
-- relation instances and the same original body are used on both sides.
def ValidUses (ps : Equations) (js : List Job) (rs : Types)
    (base : Sub) (us : ι → Sub) :=
  model ps js base ∧ ∀ j, model ps js (us j) ∧ same rs (us j) base

def InstancesAt (s : Sub) (frozen : List Nat) (base : Sub) (us : ι → Sub) :=
  ∀ j, ∃ u : Sub, (∀ i ∈ frozen, u i = base i) ∧ us j = act u ∘ s

theorem exactRoots (p : Principal ps js s) (rs : Types) (b : model ps js base)
    (us : ι → Sub) :
    ValidUses ps js rs base us ↔ InstancesAt s (support (Sharing.normal s rs)) base us := by
  simp only [ValidUses,InstancesAt,one p b,b,true_and]

theorem after (p : Principal (ps ++ more) js s) (ok : regular s)
    (h : Later.Keeps (roots fixed out ps js) (fun u => solves u more))
    (v : ValidUses (ps ++ more) js (roots fixed out ps js) base us) :
    InstancesAt s (Required s fixed out) base us := by
  intro j
  obtain ⟨u,k,e⟩ := (exactRoots p _ v.1 us).mp v j
  exact ⟨u,fun _ m => k _ (includes (Later.asPrincipal p) ok h m),e⟩

-- In particular every pair of uses agrees on the final ineligible slots.
theorem agree {ι : Type} {us : ι → Sub} (p : Principal (ps ++ more) js s) (ok : regular s)
    (h : Later.Keeps (roots fixed out ps js) (fun u => solves u more))
    (v : ValidUses (ps ++ more) js (roots fixed out ps js) base us)
    (m : k ∈ Required s fixed out) (i j : ι) :
    (us : ι → Sub) i k = us j k := by
  have shared (l : ι) : us l k = base k := by
    have u := includes (Later.asPrincipal p) ok h m
    have q := (one p v.1 _ (us l)).mpr (v.2 l)
    obtain ⟨w,keep,eq⟩ := q
    have point : s k = hole k := by
      obtain ⟨t,_,mem⟩ := (excludedIff ..).mp u
      have e : act s (act s t) = act s t := by
        rw [←comp,show act s ∘ s = s from funext (p.2 s p.1)]
      exact (exactSupport ..).mp e k mem
    rw [eq,Function.comp_apply,point,act,keep k u]
  exact (shared i).trans (shared j).symm

-- Exact arities, arbitrary finite jobs, arbitrary family of copies, including
-- the empty family. Existing instance resolution is reflected in fixed.
theorem general (accept : Net.solved (ps ++ more) js = true)
    (typed : ∃ u, model (ps ++ more) js u ∧ regular u)
    (h : Later.Keeps (roots fixed out ps js) (fun u => solves u more))
    (ι : Type) :
    ∃ s, Principal (ps ++ more) js s ∧
      ∀ base (us : ι → Sub), ValidUses (ps ++ more) js (roots fixed out ps js) base us →
        InstancesAt s (Required s fixed out) base us := by
  rw [Net.solved,decision] at accept
  obtain ⟨s,p⟩ := existsPrincipal accept
  obtain ⟨u,a,r⟩ := typed
  exact ⟨s,p,fun _ _ v => after p (regularMGU p a r) h v⟩

-- The shorter wording works if all additional negative slots are already
-- covered by the captured types or the binding and payload tests.
def narrow (fixed : Types) (out : Shape) (js : List Job) :=
  protect fixed (out :: js.map (fun j => j.use.payload))

theorem enough (p : Principal (ps ++ more) js s) (ok : regular s)
    (h : Later.Keeps (roots fixed out ps js) (fun u => solves u more))
    (covers : support (roots fixed out ps js) ⊆ support (narrow fixed out js))
    (v : ValidUses (ps ++ more) js (narrow fixed out js) base us) :
    InstancesAt s (Required s fixed out) base us := by
  refine after p ok h ⟨v.1,fun j => ⟨(v.2 j).1,?_⟩⟩
  exact (rootsIff ..).mpr fun _ m => (rootsIff ..).mp (v.2 j).2 _ (covers m)

-- A simple syntactic corollary: no residual ordinary equations, all
-- sources captured, and only positive holes in append result patterns.
theorem commonCase (src : ∀ j ∈ js, j.src ∈ fixed)
    (res : ∀ j ∈ js, bad pos j.use.result = []) :
    support (roots fixed out [] js) ⊆ support (narrow fixed out js) := by
  have sub (t : Shape) (p : Sign) : bad p t ⊆ fv t := by
    induction t generalizing p with
    | atom => simp [bad]
    | hole i => cases p <;> simp [bad,fv]
    | app a b l r =>
      intro i u
      exact List.mem_append.mpr ((List.mem_append.mp u).imp (fun m => l _ m) (fun m => r _ m))
  intro i m
  simp only [roots,narrow,protect,support,List.flatMap_append,List.mem_append] at m ⊢
  rcases m with f|f
  · exact .inl f
  obtain ⟨t,k,q⟩ := List.mem_flatMap.mp f
  obtain ⟨n,u,rfl⟩ := List.mem_map.mp k
  have e : i = n := by simpa [fv] using q
  subst i
  have endCase (v : n ∈ blocked (out :: js.map (fun j => j.use.payload))) :
      n ∈ (fixed.flatMap fv) ∨ n ∈ ((blocked (out :: js.map (fun j => j.use.payload))).map hole).flatMap fv :=
    .inr (List.mem_flatMap.mpr ⟨_,List.mem_map.mpr ⟨n,v,rfl⟩,by simp [fv]⟩)
  obtain ⟨t,mem,z⟩ := List.mem_flatMap.mp u
  simp only [inspect,eqTerms,List.flatMap_nil,List.nil_append,List.mem_cons] at mem
  rcases mem with rfl|mem
  · exact endCase (List.mem_flatMap.mpr ⟨_,by simp,z⟩)
  obtain ⟨j,m,k⟩ := List.mem_flatMap.mp mem
  simp only [List.mem_cons,List.not_mem_nil,or_false] at k
  rcases k with e|e|e
  · subst t; exact .inl (List.mem_flatMap.mpr ⟨_,src j m,sub _ _ z⟩)
  · subst t
    exact endCase (List.mem_flatMap.mpr ⟨j.use.payload,
      List.mem_cons_of_mem _ (List.mem_map.mpr ⟨j,m,rfl⟩),z⟩)
  · subst t; rw [res j m] at z; contradiction
end Eligibility.Uses
