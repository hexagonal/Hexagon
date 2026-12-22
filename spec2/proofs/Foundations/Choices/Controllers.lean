import Foundations.Eligibility.Anchors

namespace Cuts
open Visible Shape Authority AppendModel.Net Eligibility

-- At a binding after ordinary unification. The fixed list includes captures,
-- earlier shared types and any already ineligible evidence variables.
-- This fragment tests variance for computed bindings only. Functional
-- dependencies are known now, never obtained by peeking through pending jobs.
structure Cut where
  fixed : Types
  computed : Bool
  result : Shape
  pending : List Job
  deps : Rules

def Cut.seeds (c : Cut) : Types :=
  if c.computed then roots c.fixed c.result [] c.pending else c.fixed

def Cut.shared (c : Cut) := held c.seeds [] c.deps
def Cut.waits (c : Cut) (need : Types) := support need ⊆ c.shared
def Cut.canWait (c : Cut) (need : Types) := (support need).all fun i => decide (i ∈ c.shared)

theorem test (c : Cut) (ts : Types) : c.canWait ts = true ↔ c.waits ts := by
  simp [Cut.canWait,Cut.waits,List.subset_def]

-- Compare two assignments before any additional equations. The dependency
-- graph states sufficient conditions for agreement, not a unification oracle.
def respects (c : Cut) (s u : Sub) :=
  Sharing.agreeOn c.seeds s u ∧ ExportCheck.closed (fun i => s i = u i) c.deps

theorem uniform (w : c.waits need) (ok : respects c s u) :
    Sharing.agreeOn need s u := by
  apply (AppendModel.Instances.rootsIff ..).mpr
  intro i m
  have start := (AppendModel.Instances.rootsIff ..).mp ok.1
  apply (ExportCheck.closure (support c.seeds ++ []) c.deps).2.2 _ _ ok.2 i (w m)
  simpa using start

-- Sharp for this graph abstraction. Failure is a lack of a guarantee from
-- the shared roots, not a claim that two legal source programs must exist.
theorem exactTest (c : Cut) (need : Types) :
    c.canWait need = true ↔
      ∀ s u, respects c s u → Sharing.agreeOn need s u := by
  rw [test]
  refine ⟨fun h _ _ e => uniform h e, ?_⟩
  intro all i m
  apply (least c.seeds [] c.deps i).mpr
  intro s hs
  have h : respects c s hole :=
    ⟨(AppendModel.Instances.rootsIff ..).mpr ((environment ..).mp hs.1),hs.2.2⟩
  exact (AppendModel.Instances.rootsIff ..).mp (all s hole h) i m

def answer (pick : Types → Option α) (need : Types) (s : Sub) :=
  pick (Sharing.normal s need)

-- Even rejection is uniform. An arbitrary set of uses can be validated
-- against one fixed decision in the body.
theorem once {c : Cut} {need : Types} (w : c.waits need) (pick : Types → Option α)
    (base : Sub) (us : ι → Sub) (ok : ∀ j, respects c base (us j)) :
    ∀ j, answer pick need base = answer pick need (us j) := by
  intro j
  exact congrArg pick (List.map_congr_left (uniform w (ok j)))

-- The dependency of field type on receiver type follows from functional
-- lookup. The actual table may depend on the complete receiver instance.
def reads (lookup : Shape → String → Option Shape) (key : String) (r v : Nat) (s : Sub) :=
  lookup (s r) key = some (s v)

theorem fieldRule (a : reads lookup key r v s) (b : reads lookup key r v u) :
    ExportCheck.closed (fun i => s i = u i) [([r],v)] := by
  intro rule m h
  rw [List.mem_singleton] at m
  subst rule
  have same : s r = u r := h r (by simp)
  exact Option.some.inj (a.symm.trans ((congrArg (fun t => lookup t key) same).trans b))

theorem computedDomain (fixed : Types) (r : Nat) (y : Shape) (js : List Job) (rs : Rules) :
    Cut.waits ⟨fixed,true,fn (hole r) y,js,rs⟩ [hole r] := by
  let c : Cut := ⟨fixed,true,fn (hole r) y,js,rs⟩
  change c.waits _
  intro i m
  have e : i = r := by simpa [support,fv] using m
  subst i
  apply (ExportCheck.closure (support c.seeds ++ []) c.deps).1
  have mem : hole r ∈ c.seeds := by
    apply List.mem_append_right
    apply List.mem_map.mpr
    exact ⟨r,List.mem_flatMap.mpr ⟨fn (hole r) y,by simp [inspect,c],by simp [bad,Eligibility.flip]⟩,rfl⟩
  exact List.mem_append_left _ (List.mem_flatMap.mpr ⟨_,mem,by simp [fv]⟩)

end Cuts
