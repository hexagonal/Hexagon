import Callbacks.FinalCalls
namespace CallStudy
namespace Slots
open Spine

-- One shared numeric variable after ordinary structural equalities.
-- A rigid site requires equality (a stored user box, product or arrow).
inductive Mode where
  | scalar | view | rigid
  deriving DecidableEq
open Mode
abbrev Facts := List (Mode × T)
def fitsAt (m : Mode) (x t : T) : Prop :=
  match m with
  | scalar => fits false x t
  | view => fits true x t
  | rigid => x = t
instance (m x t) : Decidable (fitsAt m x t) := by
  unfold fitsAt; cases m <;> infer_instance
def legal (ps : Facts) (t : T) := ∀ p ∈ ps, fitsAt p.1 p.2 t
instance (ps t) : Decidable (legal ps t) := by unfold legal; infer_instance

inductive Answer where
  | pending | reject | atType (t : T)
  deriving DecidableEq
open Answer

def atTarget (ps : Facts) (t : T) :=
  if legal ps t then atType t else reject
def select (ps : Facts) (d : Option T) :=
  match d with
  | some t => atTarget ps t
  | none => match (ps.map Prod.snd).max? with
    | some t => atTarget ps t
    | none => pending

theorem lower : ∀ m x t, fitsAt m x t → x ≤ t := by intro m; cases m <;> decide
theorem between : ∀ m x t v, fitsAt m x v → x ≤ t → t ≤ v → fitsAt m x t := by intro m; cases m <;> decide
theorem directed (ps u t) : select ps (some u) = atType t ↔ legal ps u ∧ u = t := by
  simp only [select,atTarget]; split <;> simp_all

theorem chosen (ps t) : select ps none = atType t ↔
    legal ps t ∧ ∃ p ∈ ps, p.2 = t := by
  have a : select ps none = atType t ↔
      (ps.map Prod.snd).max? = some t ∧ legal ps t := by
    unfold select atTarget
    split <;> grind
  rw [a,List.max?_eq_some_iff,List.mem_map]
  constructor
  · exact fun w => ⟨w.2,w.1.1⟩
  · rintro ⟨h,m⟩
    refine ⟨⟨m,?_⟩,h⟩
    rintro _ i
    obtain ⟨p,w,rfl⟩ := List.mem_map.mp i
    exact lower _ _ _ (h p w)

theorem least (ps t u) (a : select ps none = atType t) (b : legal ps u) : t ≤ u := by
  obtain ⟨_,p,m,rfl⟩ := (chosen ..).mp a
  exact lower _ _ _ (b p m)

theorem complete (ps v) (ne : ps ≠ []) (h : legal ps v) :
    ∃ t, select ps none = atType t ∧ t ≤ v := by
  have non : ps.map Prod.snd ≠ [] := by simpa
  obtain ⟨t,top⟩ := Option.ne_none_iff_exists'.mp (mt List.max?_eq_none_iff.mp non)
  rw [List.max?_eq_some_iff] at top
  obtain ⟨p,m,eq⟩ := List.mem_map.mp top.1
  have le : t ≤ v := eq ▸ lower _ _ _ (h p m)
  refine ⟨t,(chosen ..).mpr ⟨?_,p,m,eq⟩,le⟩
  intro q member
  exact between _ _ _ _ (h q member) (top.2 _ (List.mem_map.mpr ⟨q,member,rfl⟩)) le

theorem unresolved (ps d) : select ps d = pending ↔ ps = [] ∧ d = none := by
  cases d
  · simp only [select]
    cases h : (ps.map Prod.snd).max? with
    | none => have e := List.max?_eq_none_iff.mp h; simp_all
    | some t =>
      have ne : ps ≠ [] := by intro e; simp [e] at h
      simp only [atTarget]; split <;> grind
  · simp only [select,atTarget]; split <;> simp

theorem order (ps qs : Facts) (d) (h : ∀ p, p ∈ ps ↔ p ∈ qs) :
    select ps d = select qs d := by
  have z : ps = [] ↔ qs = [] := by
    cases ps <;> cases qs <;> simp_all <;> grind
  have p : select ps d = pending ↔ select qs d = pending := by simp only [unresolved,z]
  have f (t) : select ps d = atType t ↔ select qs d = atType t := by
    cases d <;> simp only [directed,chosen,legal,h]
  cases a : select ps d <;> cases b : select qs d <;> grind

-- A stored nominal fact is never converted by joining its neighbours.
theorem lock (ps d x t) (m : (rigid,x) ∈ ps) (a : select ps d = atType t) : x = t := by
  cases d with
  | none => exact ((chosen ..).mp a).1 _ m
  | some u =>
    obtain ⟨h,rfl⟩ := (directed ..).mp a
    exact h _ m

-- If two typed results differ, putting a rigid boundary around each
-- before joining them cannot possibly choose a common stored type.
theorem twoStored : ∀ x y : T,
    select [(rigid,x),(rigid,y)] none = reject ↔ x ≠ y := by decide

-- Pointwise minimality and decisions for any set of already unified
-- positions. Correlated occurrences contribute to the SAME class.
def Solution {ι : Type} (f : ι → Facts) (assign : ι → T) :=
  ∀ i, legal (f i) (assign i)
theorem jointLeast {ι : Type} (f : ι → Facts) (x : ι → T)
    (ne : ∀ i, f i ≠ []) (ok : Solution f x) :
    ∃ y, Solution f y ∧ (∀ i, select (f i) none = atType (y i)) ∧
      ∀ z, Solution f z → ∀ i, y i ≤ z i := by
  have ex := fun i => complete _ _ (ne i) (ok i)
  let y := fun i => Classical.choose (ex i)
  have g (i) : select (f i) none = atType (y i) := (Classical.choose_spec (ex i)).1
  exact ⟨y,fun i => ((chosen ..).mp (g i)).1,g,fun z k i => least _ _ _ (g i) (k i)⟩
end Slots
end CallStudy
