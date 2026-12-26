import Foundations.Selection.Project
namespace Delayed
open Visible Shape Authority Authority.Append AppendModel AppendModel.Net AppendModel.Instances
open Eligibility Sign Project

-- Use the resolved shape, not what the prefix happened to expose at the
-- original binding. Every forbidden occurrence in a slot is also forbidden
-- in its enclosing product. All frames are positive.
theorem contained (p : Path) (x : Shape) :
    bad pos x ⊆ bad pos (fill p x) := by
  induction p with
  | here => exact fun _ h => h
  | slot xs ys p ih =>
    intro i h
    rw [fill,pack_bad]
    exact List.mem_flatMap.mpr ⟨_,List.mem_append_right _ List.mem_cons_self,ih h⟩

-- Earlier computation. Later ordinary equations and later append jobs
-- over fresh and protected variables may expose the path only at discharge.
theorem inherited (p : Principal (ps ++ more) (js ++ ks) s) (ok : regular s)
    (fresh : Facts.Fresh new (inspect out ps js))
    (known : Facts.Known (roots fixed out ps js) new more ks)
    (path : Path) (x : Shape) (slot : act s out = fill path x) :
    support (Sharing.normal s fixed) ++ bad pos x ⊆
      support (Sharing.normal s (roots fixed out ps js)) := by
  intro i m
  apply Facts.safe p ok fresh known
  rcases List.mem_append.mp m with h|h
  · exact List.mem_append_left _ h
  · exact List.mem_append_right _ (slot.symm ▸ contained path x h : i ∈ bad pos (act s out))

-- The selected type can be instantiated only while respecting the earlier
-- computed binding. Even a fresh name for a reference cannot release a
-- previously protected occurrence. 'v' checks against the WHOLE graph.
theorem preserved (p : Principal (ps ++ more) (js ++ ks) s) (ok : regular s)
    (fresh : Facts.Fresh new (inspect out ps js))
    (known : Facts.Known (roots fixed out ps js) new more ks)
    (path : Path) (x : Shape) (slot : act s out = fill path x)
    (v : Uses.ValidUses (ps ++ more) (js ++ ks) (roots fixed out ps js) base us) :
    Uses.InstancesAt s (support (Sharing.normal s fixed) ++ bad pos x) base us := by
  intro i
  obtain ⟨u,h,e⟩ := (Uses.exactRoots p _ v.1 us).mp v i
  exact ⟨u,fun _ m => h _ (inherited p ok fresh known path x slot m),e⟩

-- A saved append result, before its length is known. A later use
-- requires the first position. Keep the payload's original variable.
open Eligibility.Counterexample

def saved (payload : Shape) : Job := ⟨cap,⟨payload,out⟩⟩
def keep (payload : Shape) := roots [cap] out [] [saved payload]
def first : Path := .slot [] [] .here

theorem afterUnit (a : model late [saved t] s) :
    follow first (act s out) = some (act s t) := by
  obtain ⟨xs,e,h⟩ := a.2 _ List.mem_cons_self
  have nil : xs = [] := inject (e.symm.trans a.1.1)
  subst xs
  rw [show act s out = pack [act s t] from h _ List.mem_cons_self]
  rfl

theorem storedFunction (a : model late [saved (endo (hole 1))] s)
    (b : model late [saved (endo (hole 1))] u)
    (e : same (keep (endo (hole 1))) s u) :
    follow first (act s out) = follow first (act u out) := by
  have k : s 1 = u 1 := e (hole 1) (by decide)
  simp [afterUnit a,afterUnit b,endo,fn,act,k]

def assign (t : Shape) : Sub
  | 0 => pack []
  | 1 => t
  | 3 => pack [opt t]
  | i => hole i

theorem fitsOption (t : Shape) : model late [saved (opt (hole 1))] (assign t) := by
  refine ⟨⟨rfl,trivial⟩,?_⟩
  intro j m
  rw [List.mem_singleton.mp m]
  refine ⟨[],rfl,?_⟩
  intro v h
  rw [List.mem_singleton.mp h]
  rfl

theorem storedOption : ∃ s u, model late [saved (opt (hole 1))] s ∧
    model late [saved (opt (hole 1))] u ∧ same (keep (opt (hole 1))) s u ∧
    follow first (act s out) = some (opt flag) ∧
    follow first (act u out) = some (opt text) := by
  refine ⟨_,_,fitsOption flag,fitsOption text,?_,rfl,rfl⟩
  rw [show keep (opt (hole 1)) = [cap] from by decide]
  simp [same,Sharing.agreeOn,cap,act,assign]
end Delayed
