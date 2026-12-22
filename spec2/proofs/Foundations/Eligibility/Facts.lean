import Foundations.Eligibility.Boundary
namespace Facts
open Visible Shape Authority Authority.Append AppendModel AppendModel.Net AppendModel.Instances
open Eligibility Eligibility.Sign

-- Everything learned after the binding: any equations and any further appends,
-- including those of other copies. They may mention shared types and new
-- variables, but no unshared variable of the original binding.
def Known (rs : Types) (new : List Nat) (more : Equations) (ks : List Job) :=
  ∀ t ∈ eqTerms more ++ jobTerms ks, ∀ i ∈ fv t, i ∈ new ∨ i ∈ support rs
def Fresh (new : List Nat) (ts : Types) := ∀ t ∈ ts, ∀ i ∈ fv t, i ∉ new

theorem agree {s u : Sub} (t : Shape) (h : ∀ i ∈ fv t, s i = u i) : act s t = act u t := by
  induction t with
  | atom => rfl
  | hole i => exact h i (by simp [fv])
  | app a b ha hb =>
    rw [act,act,ha fun i m => h i (List.mem_append_left _ m),
      hb fun i m => h i (List.mem_append_right _ m)]

theorem holdsOf {s u : Sub} (j : Job)
    (e : ∀ t ∈ [j.src,j.use.payload,j.use.result], act s t = act u t)
    (h : holds s j) : holds u j := by
  obtain ⟨xs,a,b⟩ := h
  have k := b j.use (List.mem_singleton_self _)
  refine ⟨xs,by rw [← e j.src (by simp),a],?_⟩
  intro v m
  rw [List.mem_singleton.mp m]
  unfold matchUse at k ⊢
  rw [← e j.use.result (by simp),← e j.use.payload (by simp),k]

theorem modelOf {s u : Sub} (e : ∀ t ∈ eqTerms ps ++ jobTerms js, act s t = act u t)
    (h : model ps js s) : model ps js u := by
  constructor
  · rw [Orders.allEqs]
    intro p m
    have q := (Orders.allEqs ..).mp h.1 p m
    rw [← e p.1 (by simp [eqTerms]; grind),← e p.2 (by simp [eqTerms]; grind),q]
  · intro j m
    exact holdsOf j (fun t w => e t (List.mem_append_right _
      (List.mem_flatMap.mpr ⟨j,m,w⟩))) (h.2 j m)

theorem parts : model (ps ++ more) (js ++ ks) s ↔ model ps js s ∧ model more ks s := by
  simp only [model,joined,List.mem_append,or_imp,forall_and]
  grind

theorem safe {s : Sub} (p : Principal (ps ++ more) (js ++ ks) s) (ok : regular s)
    (fresh : Fresh new (inspect out ps js))
    (known : Known (roots fixed out ps js) new more ks) :
    Uses.Required s fixed out ⊆ support (Sharing.normal s (roots fixed out ps js)) := by
  intro k m
  rcases List.mem_append.mp m with old|neg
  · exact already fixed out ps js s old
  apply Classical.byContradiction
  intro free
  let w : Sub := fun i => if i ∈ new then s i else paint k pos (s i)
  have own := (parts.mp p.1).1
  have rest := (parts.mp p.1).2
  have a : model ps js w := by
    refine modelOf ?_ (recolour own ok free)
    intro t mem
    refine agree t fun i u => ?_
    have : i ∉ new := fresh t (List.mem_cons_of_mem _ mem) i u
    simp [w,this]
  have b : model more ks w := by
    refine modelOf ?_ rest
    intro t mem
    refine agree t fun i u => ?_
    by_cases n : i ∈ new
    · simp [w,n]
    · rcases known t mem i u with x|x
      · exact absurd x n
      · have none : k ∉ fv (s i) := by
          intro occ
          obtain ⟨r,c,d⟩ := List.mem_flatMap.mp x
          apply free
          have q : i ∈ support [r] := by simpa [support] using d
          obtain ⟨r',c',z⟩ := (excludedIff ..).mp (Anchors.underRoot [r] q s k occ)
          rw [List.mem_singleton.mp c'] at z
          exact (excludedIff ..).mpr ⟨r,c,z⟩
        simp [w,n,untouched none]
  have fact := p.2 w (parts.mpr ⟨a,b⟩)
  have idem := p.2 s p.1
  have same : w = s := by
    funext i
    rw [← fact i]
    refine (exactSupport ..).mpr ?_
    intro j u
    have e := (exactSupport ..).mp (idem i) j u
    by_cases n : j ∈ new <;> simp [w,n,e,paint]
  have d := distribute ok k pos out (covered free (List.mem_cons_self ..))
  have o : act (paint k pos ∘ s) out = act s out := by
    refine agree out fun i u => ?_
    have n : i ∉ new := fresh out (List.mem_cons_self ..) i u
    have e := congrFun same i
    simpa [w,n] using e
  rw [o] at d
  exact (paint_iff ..).mp d.symm neg

-- So every family of uses respects the ordinary test on the completed type.
theorem uses (yes : Net.solved (ps ++ more) (js ++ ks) = true)
    (typed : ∃ u, model (ps ++ more) (js ++ ks) u ∧ regular u)
    (fresh : Fresh new (inspect out ps js))
    (known : Known (roots fixed out ps js) new more ks) (ι : Type) :
    ∃ s, Principal (ps ++ more) (js ++ ks) s ∧ ∀ base (us : ι → Sub),
      Uses.ValidUses (ps ++ more) (js ++ ks) (roots fixed out ps js) base us →
      Uses.InstancesAt s (Uses.Required s fixed out) base us := by
  rw [Net.solved,decision] at yes
  obtain ⟨s,p⟩ := existsPrincipal yes
  obtain ⟨u,m,r⟩ := typed
  refine ⟨s,p,fun base us v j => ?_⟩
  obtain ⟨u,k,e⟩ := (Uses.exactRoots p _ v.1 us).mp v j
  exact ⟨u,fun _ m => k _ (safe p (regularMGU p (by assumption) r) fresh known m),e⟩

-- Two cases outside `Anchors.exactArity`, using the projected identity.
-- First, a later use of the captured component as a function: `let (g,) = t`, then
-- `g(x)`. This gives t = (p -> q,), with a new variable in an argument position.
open Eligibility.Counterexample Eligibility.Tests
def called : Equations := [(cap,pack [fn (hole 10) (hole 11)])]
example : ¬ Anchors.VisibleBad idRoots called :=
  fun h => absurd (h (show 10 ∈ blocked (eqTerms called) by decide)) (by decide)
example : Known idRoots [10,11] called [] ∧ Fresh [10,11] (inspect out [] [identityJob]) := by
  unfold Known Fresh; decide
#guard Net.solved ([] ++ called) ([identityJob] ++ [])
-- Second, the length comes from another append on t, not from a pattern on t.
def other : List Job := [⟨cap,⟨flag,pack [hole 12,hole 13]⟩⟩]
example : Known idRoots [12,13] [] other ∧ Fresh [12,13] (inspect out [] [identityJob]) := by
  unfold Known Fresh; decide
#guard Net.solved ([] ++ []) ([identityJob] ++ other)
#guard !Net.solved [] [identityJob]

end Facts
