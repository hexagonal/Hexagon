import Foundations.Eligibility.General
namespace Eligibility.Later
open Visible Shape Authority Authority.Append AppendModel AppendModel.Net AppendModel.Instances Sign

-- Restrictions learned after generalisation. They may choose an arbitrary
-- tuple length and arbitrary types in captured/shared slots. They may not
-- specialise the binding's independent parameters. "Keeps" gives the
-- semantic condition, independent of any particular syntax for anchors.
def Keeps (rs : Types) (P : Sub → Prop) :=
  ∀ s u, P s → same rs s u → P u

def PrincipalAt (ps : Equations) (js : List Job) (P : Sub → Prop) (s : Sub) :=
  model ps js s ∧ P s ∧ ∀ u, model ps js u → P u → ∀ i, act u (s i) = u i

-- Changes to a nonshared residual variable leave every stored root intact.
theorem preserves (h : ¬ excluded s k rs) : same rs s (paint k pos ∘ s) := by
  intro t m
  have a : k ∉ fv (act s t) := fun u => h ((excludedIff ..).mpr ⟨t,m,u⟩)
  have agree (t : Shape) (a : k ∉ fv (act s t)) :
      act (paint k pos ∘ s) t = act s t := by
    induction t with
    | atom => rfl
    | hole i => exact untouched a pos
    | app x y l r =>
      simp only [act,fv,List.mem_append,not_or] at a
      rw [act,act,l a.1,r a.2]
  exact (agree t a).symm

-- This is the general version used for owner information. No upper bound
-- on the arity, equation count, alias chains, or number of pending jobs.
theorem safety (p : PrincipalAt ps js P s) (ok : regular s)
    (keeps : Keeps (roots fixed out ps js) P)
    (m : t ∈ inspect out ps js) (neg : k ∈ bad pos (act s t)) :
    excluded s k (roots fixed out ps js) := by
  apply Classical.byContradiction
  intro free
  have alt := recolour p.1 ok free
  have good := keeps _ _ p.2.1 (preserves free)
  have idemp := p.2.2 s p.1 p.2.1
  have sameSub : paint k pos ∘ s = s := by
    funext i
    rw [← p.2.2 _ alt good i]
    refine (exactSupport ..).mpr ?_
    intro j u
    have e := (exactSupport ..).mp (idemp i) j u
    simp [Function.comp_apply,e,paint]
  have d := distribute ok k pos t (covered free m)
  rw [sameSub] at d
  exact (paint_iff ..).mp d.symm neg

-- Examples of late information which satisfy Keeps: a length constraint
-- on a shared tuple, any predicate on captured types, or multiple facts.
theorem onRoot (m : t ∈ rs) (Q : Shape → Prop) :
    Keeps rs (fun s => Q (act s t)) := by
  intro s u q h
  rw [←h t m]
  exact q

theorem length (m : t ∈ rs) (n : Nat) :
    Keeps rs (fun s => ∃ xs, act s t = pack xs ∧ xs.length = n) :=
  onRoot m (fun a => ∃ xs, a = pack xs ∧ xs.length = n)

theorem together (h : Keeps rs P) (k : Keeps rs Q) : Keeps rs (fun s => P s ∧ Q s) :=
  fun s u e eq => ⟨h s u e.1 eq,k s u e.2 eq⟩

theorem asPrincipal (p : Principal (ps ++ more) js s) :
    PrincipalAt ps js (fun u => solves u more) s := by
  obtain ⟨eq,h⟩ := p.1
  rw [joined] at eq
  exact ⟨⟨eq.1,h⟩,eq.2,fun u g z => p.2 u ⟨(joined ..).mpr ⟨g.1,z⟩,g.2⟩⟩

-- The exact-arity solver supplies a
-- principal solution whenever the completed first-order graph is admitted.
theorem exactArity (yes : Net.solved (ps ++ more) js = true)
    (typed : ∃ u, model (ps ++ more) js u ∧ regular u)
    (keeps : Keeps (roots fixed out ps js) (fun u => solves u more)) :
    ∃ s, Principal (ps ++ more) js s ∧
      bad pos (act s out) ⊆ support (Sharing.normal s (roots fixed out ps js)) := by
  rw [Net.solved,decision] at yes
  obtain ⟨s,p⟩ := existsPrincipal yes
  obtain ⟨u,h,r⟩ := typed
  exact ⟨s,p,fun _ neg => safety (asPrincipal p) (regularMGU p h r)
    keeps (by simp [inspect]) neg⟩
end Eligibility.Later
